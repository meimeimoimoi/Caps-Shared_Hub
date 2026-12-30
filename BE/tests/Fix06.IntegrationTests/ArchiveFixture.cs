using Caps.Common.Domain;
using Caps.Common.Persistence;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.Features.Documents;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Documents;
using Caps.Workflow.Infrastructure.Persistence;
using Caps.Workflow.Infrastructure.Persistence.Repositories;
using Caps.Workflow.Infrastructure.Security;
using Caps.Workflow.Infrastructure.Storage;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Npgsql;
using static Caps.Workflow.Application.AiChat.DTOs.ChatDtos;

internal static class ArchiveFixture
{
    private sealed class Sources(Guid review, DateTimeOffset? settled) : ID03SourcePreview
    {
        public DateTimeOffset? Settlement { get; set; } = settled;

        public Task<DateTimeOffset?> SettlementAsync(Guid caseId, CancellationToken ct) =>
            Task.FromResult(caseId == review ? Settlement : null);

        public Task<D03SourceEvidence.Result> ReadAsync(
            Guid documentId,
            Guid actorId,
            D03SourceEvidence.Selection selection,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }

    public static async Task RunAsync(
        WorkflowDbContext db,
        WorkflowContentProtection protection,
        NpgsqlConnectionStringBuilder connection,
        Action<bool, string> check,
        Func<Func<Task>, Task> denied,
        Guid closingOwner,
        DateTimeOffset requested
    )
    {
        var now = new DateTimeOffset(2028, 2, 29, 10, 0, 0, TimeSpan.Zero);
        var owner = Guid.NewGuid();
        var profile = Guid.NewGuid();
        var expert = Guid.NewGuid();
        var settled = now.AddDays(1);
        var bytes = "%PDF-1.7\nsynthetic locked document"u8.ToArray();
        var document = Document.Upload(
            owner,
            "Synthetic",
            new(2027, 1, 1),
            new(2027, 12, 31),
            "test.pdf",
            bytes,
            now.AddDays(-1)
        );
        var source = document.Versions.Single();
        db.Documents.Add(document);
        await db.SaveChangesAsync();
        var offer = new ReviewOffer(
            profile,
            expert,
            Guid.NewGuid(),
            "HUMAN_VERIFICATION",
            1_000_000,
            20,
            48,
            24,
            30,
            72,
            3,
            50,
            30,
            ExpertEmail: "expert@caps.test"
        );
        var review = ReviewCase
            .Request(
                owner,
                "test@caps.test",
                document.Id,
                source.Id,
                offer,
                "Synthetic review",
                null,
                ReviewCase.ContractVersion,
                now.AddMinutes(-30)
            )
            .Case;
        review.ConfirmPayment(now.AddMinutes(-25));
        source.LockForReview(review.Id);
        review.Accept(profile, expert, now.AddMinutes(-20));
        var clientMessage = CaseMessage.Post(
            review,
            owner,
            "PRIVATE_CLIENT_TEXT",
            now.AddMinutes(-18)
        );
        var expertMessage = CaseMessage.Post(
            review,
            expert,
            "PRIVATE_EXPERT_TEXT",
            now.AddMinutes(-17)
        );
        review.Deliver(
            profile,
            expert,
            ReviewCase.Verified,
            "Synthetic private review",
            null,
            ["Synthetic citation"],
            true,
            now.AddMinutes(-5)
        );
        review.Confirm(owner, now);
        var result = DocumentVersion.ExpertReview(review, 2, now);
        db.DocumentVersions.Add(result);
        db.ReviewCases.Add(review);
        await db.SaveChangesAsync();
        document.SyncReview(false, result.Id, true, now);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        await using (var trial = await db.Database.BeginTransactionAsync())
        {
            db.CaseMessages.AddRange(clientMessage, expertMessage);
            var opened = new CaseFileOpen(
                review.Id,
                expert,
                "PRIVATE_FILENAME.pdf",
                now.AddMinutes(-16)
            );
            db.CaseFileOpens.Add(opened);
            await db.SaveChangesAsync();
            foreach (
                var (id, actor, action) in new[]
                {
                    (clientMessage.Id, owner, "CASE_MESSAGE_SENT"),
                    (expertMessage.Id, expert, "CASE_MESSAGE_SENT"),
                    (opened.Id, expert, "CASE_FILE_OPENED"),
                }
            )
            {
                var payload = (
                    await db.EventOutbox.AsNoTracking().SingleAsync(x => x.Id == id)
                ).Payload;
                check(
                    payload.Contains(action)
                        && payload.Contains(actor.ToString())
                        && payload.Contains(review.Id.ToString())
                        && !payload.Contains("PRIVATE_"),
                    "case activity keeps actor and case without content: " + action
                );
            }
            await trial.RollbackAsync();
        }
        db.ChangeTracker.Clear();
        await ActivityFixture.RunAsync(db, connection, review, result, owner, now, check);
        await db.Database.ExecuteSqlRawAsync(LocalOfficialArchive.Schema);
        await db.Database.ExecuteSqlRawAsync(
            """
            CREATE TABLE IF NOT EXISTS workspace.document_erasure_local(id uuid PRIMARY KEY,state jsonb NOT NULL);
            CREATE TABLE IF NOT EXISTS workspace.privacy_event_local(resource_id uuid,kind text,owner_id uuid,occurred_at timestamptz,deadline timestamptz,PRIMARY KEY(resource_id,kind));
            CREATE TABLE IF NOT EXISTS workspace.draft_renewal_local(id uuid PRIMARY KEY,renewed_at timestamptz);
            """
        );
        using var scanner = new ManagedFileScan(
            new ConfigurationBuilder().Build(),
            "workspace",
            "document_version"
        );
        var port = int.Parse(
            Environment.GetEnvironmentVariable("FIX06_S3")!,
            System.Globalization.CultureInfo.InvariantCulture
        );
        using var storage = new S3ObjectStorage(
            Options.Create(
                new StorageOptions
                {
                    ServiceUrl = $"http://127.0.0.1:{port}",
                    AccessKey = connection.Database!,
                    SecretKey = connection.Password!,
                    Bucket = connection.Database!,
                    CreateBucket = true,
                }
            ),
            NullLogger<S3ObjectStorage>.Instance,
            scanner,
            protection
        );
        await storage.PutAsync(source.FileUrl!, bytes, "application/pdf", default);
        var archive = new LocalOfficialArchive(db, protection, storage);
        var sources = new Sources(review.Id, null);
        var policy = new LocalPrivacyJournal(
            PolicyHistory.File(Path.Join(Path.GetTempPath(), Guid.NewGuid().ToString("N"))),
            [],
            [],
            TimeProvider.System
        );
        using var cache = new TemporaryChatStore(new FixtureClock(settled), policy);
        LocalRetention At(DateTimeOffset at) =>
            new(
                db,
                policy,
                new FixtureClock(at),
                storage,
                sources,
                archive,
                [cache],
                new RetentionStart(DateTimeOffset.UnixEpoch)
            );
        var erasure = new BusinessErasure(
            db,
            storage,
            new WorkCalendar([]),
            new FixtureClock(settled),
            new BusinessErasure.BusinessErasureReviewers(
                new HashSet<Guid>(),
                new Dictionary<Guid, IReadOnlySet<Guid>>()
            ),
            policy
        );
        async Task<byte[]> Read(Guid actor, DateTimeOffset at)
        {
            var handler = new OpenDocumentVersionFile.OpenDocumentVersionFileHandler(
                new DocumentRepository(db),
                new DocumentVersionRepository(db),
                storage,
                new DocumentFileExporter(),
                erasureRequests: [erasure],
                retention: At(at)
            );
            var opened = await handler.HandleAsync(
                new(document.Id, source.Id, actor, null),
                default
            );
            await using var stream = opened.Content;
            await using var buffer = new MemoryStream();
            await stream.CopyToAsync(buffer);
            return buffer.ToArray();
        }
        await denied(() => Read(owner, settled));
        var unknown = await At(settled).InventoryAsync("official", default);
        sources.Settlement = settled;
        var first = (await At(now.AddDays(180)).InventoryAsync("working", default)).Single();
        var before = (
            await At(settled.AddYears(5).AddTicks(-1)).InventoryAsync("official", default)
        ).Single();
        var boundary = (await At(settled.AddYears(5)).InventoryAsync("official", default)).Single();
        check(
            unknown.Single().Held
                && first.Age == 180
                && before.Age == 4
                && boundary.Age == 5
                && boundary.Files == 1,
            "inventory distinguishes closure, calendar anniversaries and missing settlement"
        );
        await denied(() => Read(expert, settled));
        await denied(() => Read(owner, settled.AddTicks(-1)));
        await At(settled).SweepAsync(default);
        check(
            (await Read(owner, settled)).SequenceEqual(bytes),
            "owner can read the protected snapshot only after the separate settlement anchor"
        );
        var count = await db
            .Database.SqlQueryRaw<int>(
                """SELECT count(*)::int AS "Value" FROM official_local.snapshot WHERE payload LIKE 'caps-protected-v1:%' AND payload NOT LIKE '%Synthetic%'"""
            )
            .SingleAsync();
        check(count == 2, "source and reviewed result sealed once without plaintext");
        try
        {
            await db.Database.ExecuteSqlRawAsync(
                "UPDATE official_local.snapshot SET payload='tampered'"
            );
            throw new InvalidOperationException("Snapshot update succeeded");
        }
        catch (PostgresException error) when (error.SqlState == "P0001") { }
        check(
            await storage.EraseAndConfirmAsync(source.FileUrl!, default),
            "only the synthetic working file removed"
        );
        await At(settled.AddYears(4)).SweepAsync(default);
        check(
            (await Read(owner, settled.AddYears(5).AddTicks(-1))).SequenceEqual(bytes),
            "independent archived bytes still readable just before five years"
        );
        await denied(() => Read(owner, settled.AddYears(5)));
        sources.Settlement = settled.AddDays(2);
        await denied(() => Read(owner, settled.AddYears(5)));
        sources.Settlement = settled;
        var pending = await erasure.SubmitAsync(document.Id, owner, default);
        pending = await erasure.RetryAsync(document.Id, owner, default);
        check(
            !pending.IsComplete
                && pending.Copies.All(c => c.Status == DocumentErasure.CopyStatus.Retained),
            "erasure does not overwrite retention or claim success on official copies"
        );
        await denied(() => Read(owner, settled.AddDays(1)));
        await using var failingDb = new WorkflowDbContext(
            new DbContextOptionsBuilder<WorkflowDbContext>()
                .UseNpgsql(connection.ConnectionString)
                .AddInterceptors(new RejectReceipt())
                .Options,
            protection
        );
        var failing = new LocalRetention(
            failingDb,
            policy,
            new FixtureClock(settled),
            storage,
            sources,
            archive,
            [cache],
            new RetentionStart(DateTimeOffset.UnixEpoch)
        );
        await TestChatAsync(db, At(settled), settled, check, cache, failing);

        // Exercise early erasure with an unexpired draft and a second owner's control.
        Document NewDraft(Guid user) =>
            Document.Upload(
                user,
                "Fixture draft",
                new(2025, 1, 1),
                new(2025, 12, 31),
                "draft.pdf",
                bytes,
                requested.AddDays(-1)
            );
        var draft = NewDraft(closingOwner);
        var control = NewDraft(owner);
        db.Documents.AddRange(draft, control);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        var key = draft.Versions.Single().FileUrl!;
        await storage.PutAsync(key, bytes, "application/pdf", default);
        async Task<bool> RunClosure(DateTimeOffset at) =>
            await FixtureClosure.RunAsync(
                db,
                new WorkflowClosureStep(db, [cache], [At(at)]),
                closingOwner,
                new FixtureClock(at),
                default
            );
        check(
            await RunClosure(requested)
                && await db.Documents.AnyAsync(d => d.Id == draft.Id)
                && !await RunClosure(requested.AddHours(23)),
            "early draft inventory is durable before erasure and honors the retry time"
        );
        check(
            await RunClosure(requested.AddDays(1))
                && !await db.Documents.AnyAsync(d => d.Id == draft.Id)
                && !await db.DocumentVersions.AnyAsync(v => v.DocumentId == draft.Id)
                && await db.Documents.AnyAsync(d => d.Id == control.Id)
                && await db.Documents.AnyAsync(d => d.Id == document.Id),
            "account closure confirms an eligible unexpired draft and preserves the other owner's documents"
        );
        await TestTransitionAsync(db, storage, sources, archive, cache, bytes, check);
    }

    /// <summary>
    /// FIX-06 01/05: a 150-day-old draft and old chats under a retroactive cut to 30 days stay until D + 90,
    /// each conversation keeps its own clock, and a later configuration change cannot move D.
    /// </summary>
    private static async Task TestTransitionAsync(
        WorkflowDbContext db,
        S3ObjectStorage storage,
        ID03SourcePreview sources,
        LocalOfficialArchive archive,
        TemporaryChatStore cache,
        byte[] bytes,
        Action<bool, string> check
    )
    {
        var start = new DateTimeOffset(2031, 1, 1, 0, 0, 0, TimeSpan.Zero);
        var due = start.AddDays(RetentionTransition.Days);
        // The earlier steps recorded their own start date; this step owns D from here on
        await db.Database.ExecuteSqlRawAsync(
            "DELETE FROM workspace.privacy_event_local WHERE kind LIKE 'retention-start%'"
        );
        var approved = new[] { "draft", "history" }
            .Select(
                (key, index) =>
                    new PrivacyPolicy.Change(
                        new(key, 30, index + 1, true, start, "Synthetic cut"),
                        90,
                        Guid.NewGuid(),
                        start.AddDays(-11),
                        Guid.NewGuid(),
                        start.AddDays(-10)
                    )
            )
            .ToList();
        var stored = System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(approved);
        var user = Guid.NewGuid();
        var old = start.AddDays(-150);
        var draft = Document.Upload(
            user,
            "Transition draft",
            new(2030, 1, 1),
            new(2030, 12, 31),
            "draft.pdf",
            bytes,
            old
        );
        var quiet = Conversation.Create(user, "Test", old);
        var active = Conversation.Create(user, "Test", old);
        var resumed = Conversation.Create(user, "Resumed", old);
        var fresh = Conversation.Create(user, "New", start.AddDays(10));
        db.Documents.Add(draft);
        db.Conversations.AddRange(quiet, active, resumed, fresh);
        db.ChatMessages.AddRange(
            ChatMessage.CreateUserMessage(quiet.Id, "Sample", null, null, old),
            ChatMessage.CreateUserMessage(active.Id, "Sample", null, null, old),
            // Only a new user message extends a chat; an answer or a view does not
            ChatMessage.CreateAiMessage(
                quiet.Id,
                "Test",
                ChatMessageScopeResult.InScope,
                ChatMessageAnswerStatus.Answered,
                null,
                null,
                null,
                start.AddDays(80)
            ),
            ChatMessage.CreateUserMessage(active.Id, "Sample", null, null, start.AddDays(80))
        );
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        await storage.PutAsync(draft.Versions.Single().FileUrl!, bytes, "application/pdf", default);

        LocalPrivacyJournal Policy(DateTimeOffset at) =>
            new LocalPrivacyJournal(
                new PolicyHistory(() => stored, b => stored = b),
                [],
                [],
                new FixtureClock(at)
            );
        Task<DraftRetention> DraftAsync(DateTimeOffset at, bool renew) =>
            new BusinessErasure(
                db,
                storage,
                new WorkCalendar([]),
                new FixtureClock(at),
                new BusinessErasure.BusinessErasureReviewers(
                    new HashSet<Guid>(),
                    new Dictionary<Guid, IReadOnlySet<Guid>>()
                ),
                Policy(at),
                new RetentionStart(start)
            ).DraftAsync(draft.Id, user, renew, default);
        Task SweepAsync(DateTimeOffset at, DateTimeOffset? configured) =>
            new LocalRetention(
                db,
                Policy(at),
                new FixtureClock(at),
                storage,
                sources,
                archive,
                [cache],
                new RetentionStart(configured)
            ).SweepAsync(default);
        async Task<DateTimeOffset?> Deadline(Guid id, string kind) =>
            await db
                .Database.SqlQuery<DateTimeOffset?>(
                    $"""SELECT deadline AS "Value" FROM workspace.privacy_event_local WHERE resource_id={id} AND kind={kind}"""
                )
                .SingleOrDefaultAsync();
        async Task<bool> Kept(params Guid[] chats) =>
            await db.Conversations.CountAsync(c => chats.Contains(c.Id)) == chats.Length;

        var config = new ConfigurationBuilder().AddInMemoryCollection().Build();
        var disabled = RetentionStart.ForFixture(config);
        await SweepAsync(start, disabled.ConfiguredAt);
        check(
            await Kept(quiet.Id, active.Id)
                && await db.Documents.AnyAsync(d => d.Id == draft.Id)
                && await disabled.PeekAsync(db, default) == null,
            "no effective date leaves old drafts and chat intact"
        );
        config["Fix06:UseDemoSchedule"] = "true";
        var demo = RetentionStart.ForFixture(config);
        var effective = new DateTimeOffset(2027, 1, 1, 0, 0, 0, TimeSpan.FromHours(7));
        check(
            demo.PublishedAt == effective.AddDays(-31)
                && demo.ConfiguredAt == effective
                && demo.NoticeDays == 20
                && !demo.Automatic,
            "demo publication and start are UTC+7 and do not enable maintenance"
        );
        var preview = System.Text.Json.JsonSerializer.SerializeToElement(
            await demo.ScheduleAsync(db, effective, default)
        );
        check(
            preview.GetProperty("TransitionUntil").GetDateTimeOffset()
                == new DateTimeOffset(2027, 4, 1, 0, 0, 0, TimeSpan.FromHours(7))
                && await disabled.PeekAsync(db, default) == null,
            "dashboard shows 1 April without activating the demo"
        );
        config["Fix06:UseDemoSchedule"] = "false";
        config["Fix06:PublishedAt"] = "2026-12-01T00:00:00+07:00";
        foreach (var days in new[] { 7, 20 })
        {
            config["Fix06:IncludesFeeChange"] = (days == 20).ToString();
            var edge = effective.AddDays(days - 31);
            config["Fix06:RetentionStartsAt"] = edge.AddSeconds(-1).ToString("O");
            var rejected = false;
            try
            {
                RetentionStart.ForFixture(config);
            }
            catch (InvalidOperationException)
            {
                rejected = true;
            }
            config["Fix06:RetentionStartsAt"] = edge.ToString("O");
            check(
                rejected && RetentionStart.ForFixture(config).ConfiguredAt == edge,
                $"notice window of {days} days is enforced to the second"
            );
        }
        await SweepAsync(start.AddDays(-1), start);
        check(
            await db.Documents.AnyAsync(d => d.Id == draft.Id)
                && await Kept(quiet.Id, active.Id)
                && await Deadline(quiet.Id, "chat-warning") == null,
            "nothing is swept or announced before D"
        );
        db.InputSnapshots.Add(
            new InputSnapshot
            {
                DocumentId = draft.Id,
                VersionNo = 2,
                CreatedBy = user,
                CreatedAt = start,
                Data = "{}",
            }
        );
        db.ChatMessages.AddRange(
            ChatMessage.CreateUserMessage(resumed.Id, "Sample", null, null, start.AddDays(10)),
            ChatMessage.CreateUserMessage(fresh.Id, "Sample", null, null, start.AddDays(10))
        );
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        check(
            (await DraftAsync(start, false)).ExpiresAt == due
                && (await DraftAsync(start.AddDays(10), true)).ExpiresAt == due,
            "the draft API preserves D + 90 after a save at D and renewal on day 10"
        );
        await SweepAsync(start.AddDays(40), start);
        await SweepAsync(start.AddDays(40), start);
        check(
            await Kept(resumed.Id)
                && !await db.Conversations.AnyAsync(c => c.Id == fresh.Id)
                && await db.Documents.AnyAsync(d => d.Id == draft.Id)
                && await Deadline(draft.Id, "draft-pending") == null,
            "at D + 40 only the new chat expires despite identical activity dates"
        );
        await SweepAsync(start.AddDays(85), start);
        check(
            await db.Documents.AnyAsync(d => d.Id == draft.Id)
                && await Kept(quiet.Id, active.Id)
                && await Deadline(draft.Id, "draft-warning") == due
                && await Deadline(quiet.Id, "chat-warning") == due
                && await Deadline(resumed.Id, "chat-warning") == due
                && (await DraftAsync(start.AddDays(85), false)).ExpiresAt == due
                && await Deadline(active.Id, "chat-warning") == null,
            "a 150-day draft and an old chat cut to 30 days show D + 90 and are kept until then"
        );
        await SweepAsync(start.AddDays(89), start.AddDays(60));
        check(
            await db.Documents.AnyAsync(d => d.Id == draft.Id)
                && await Kept(quiet.Id, active.Id)
                && await new RetentionStart(start.AddDays(60)).ResolveAsync(
                    db,
                    start.AddDays(89),
                    default
                ) == start
                && await Deadline(
                    Guid.Parse("f1060105-0000-4000-8000-000000000001"),
                    "retention-start-mismatch"
                ) == start.AddDays(60),
            "a restart with a changed start date keeps the recorded D and flags the mismatch"
        );
        await SweepAsync(due.AddMicroseconds(-1), start);
        check(
            await Kept(resumed.Id)
                && await Deadline(draft.Id, "draft-final-warning") == due
                && await Deadline(draft.Id, "draft-pending") == null,
            "the final warning agrees with the draft API immediately before D + 90"
        );
        await SweepAsync(due, start);
        check(
            !await db.Conversations.AnyAsync(c => c.Id == resumed.Id)
                && await Deadline(draft.Id, "draft-pending") == due
                && await db.Documents.AnyAsync(d => d.Id == draft.Id),
            "at D + 90 the resumed chat expires and draft erasure is queued"
        );
        await SweepAsync(due.AddDays(1), start.AddDays(60));
        check(
            !await db.Documents.AnyAsync(d => d.Id == draft.Id),
            "after D + 90 the draft is erased"
        );
        check(
            !await db.Conversations.AnyAsync(c => c.Id == quiet.Id) && await Kept(active.Id),
            "after D + 90 the quiet chat is erased while the newer conversation stays"
        );
    }

    private sealed class RejectReceipt
        : Microsoft.EntityFrameworkCore.Diagnostics.DbCommandInterceptor
    {
        public override ValueTask<Microsoft.EntityFrameworkCore.Diagnostics.InterceptionResult<int>> NonQueryExecutingAsync(
            System.Data.Common.DbCommand command,
            Microsoft.EntityFrameworkCore.Diagnostics.CommandEventData eventData,
            Microsoft.EntityFrameworkCore.Diagnostics.InterceptionResult<int> result,
            CancellationToken cancellationToken = default
        )
        {
            if (
                command.CommandText.Contains(
                    "INSERT INTO review.event_outbox",
                    StringComparison.Ordinal
                )
            )
            {
                throw new IOException("Outbox fixture unavailable");
            }
            return base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
        }
    }

    private static async Task TestChatAsync(
        WorkflowDbContext db,
        LocalRetention retention,
        DateTimeOffset now,
        Action<bool, string> check,
        TemporaryChatStore cache,
        LocalRetention failing
    )
    {
        var actor = Guid.NewGuid();
        var expired = Conversation.Create(actor, "Test", now.AddDays(-95));
        var kept = Conversation.Create(actor, "Test", now.AddDays(-100));
        db.Conversations.AddRange(expired, kept);
        db.ChatMessages.Add(
            ChatMessage.CreateUserMessage(expired.Id, "Sample", null, null, now.AddDays(-90))
        );
        db.ChatMessages.Add(
            ChatMessage.CreateUserMessage(kept.Id, "Sample", null, null, now.AddDays(-89))
        );
        foreach (var days in new int?[] { null, 89, 90 })
        {
            var answer = ChatMessage.CreateAiMessage(
                expired.Id,
                "Test",
                ChatMessageScopeResult.InScope,
                ChatMessageAnswerStatus.Answered,
                null,
                null,
                null,
                now.AddDays(-90)
            );
            db.ChatMessages.Add(answer);
            var report = ChatAnswerReport.Create(
                answer,
                actor,
                ChatAnswerReportReason.OffTopic,
                null,
                null,
                0,
                null,
                null,
                "{}",
                now.AddDays(-90)
            );
            if (days.HasValue)
            {
                report.Resolve(
                    Guid.NewGuid(),
                    ChatAnswerReportStatus.Confirmed,
                    null,
                    now.AddDays(-days.Value)
                );
            }
            db.ChatAnswerReports.Add(report);
        }
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        var scope = new ChatScope(actor, Guid.NewGuid(), expired.Id, false);
        var other = scope with { Conversation = kept.Id };
        foreach (var session in new[] { scope, other })
        {
            ChatMessageDto Msg(string sender) =>
                new(
                    Guid.NewGuid(),
                    session.Conversation,
                    sender,
                    "test",
                    null,
                    null,
                    null,
                    ChatMessageAnswerStatus.Answered,
                    null,
                    now
                );
            var op = cache.Begin(session, []);
            cache.Finish(
                op,
                new(Msg(ChatMessageSender.User), Msg(ChatMessageSender.AI)),
                [new("sample.txt", "text/plain", "YWJj")]
            );
        }
        check(
            cache.Files(scope).Length == 1 && cache.Files(other).Length == 1,
            "both conversations have independent in-memory attachments"
        );
        try
        {
            await failing.SweepAsync(default);
            throw new InvalidOperationException("Expected the fixture to refuse the receipt");
        }
        catch (IOException e) when (e.Message == "Outbox fixture unavailable")
        {
            check(
                await db.Conversations.AnyAsync(c => c.Id == expired.Id)
                    && cache.Files(scope).Length == 1
                    && !await db.EventOutbox.AnyAsync(x =>
                        x.Payload.Contains(expired.Id.ToString())
                        && x.Payload.Contains("AI_CONVERSATION_EXPIRED")
                    ),
                "refusing the outbox insert rolls back the chat delete and preserves the attachment context"
            );
        }
        await retention.SweepAsync(default);
        check(
            cache.Files(scope).Length == 0 && cache.Files(other).Length == 1,
            "scheduled erasure clears only the expired chat's attachment scope"
        );
        await retention.SweepAsync(default);
        check(
            !await db.Conversations.AnyAsync(c => c.Id == expired.Id)
                && await db.Conversations.AnyAsync(c => c.Id == kept.Id)
                && await db.ChatAnswerReports.CountAsync(r => r.ReporterUserId == actor) == 2
                && await db.ChatAnswerReports.AnyAsync(r =>
                    r.ReporterUserId == actor && r.ResolvedAt == null
                ),
            "last user message controls expiry while open and recently resolved reports survive two sweeps"
        );
        var expiredEvents = await db
            .EventOutbox.AsNoTracking()
            .Where(x => x.Payload.Contains("AI_CONVERSATION_EXPIRED"))
            .Select(x => x.Payload)
            .ToListAsync();
        check(
            expiredEvents.Count(x => x.Contains(expired.Id.ToString())) == 1
                && !expiredEvents.Any(x => x.Contains(kept.Id.ToString()))
                && expiredEvents.All(x => !x.Contains("Sample") && !x.Contains("sample.txt")),
            "two sweeps queue one automatic chat receipt without content or filenames"
        );
    }
}
