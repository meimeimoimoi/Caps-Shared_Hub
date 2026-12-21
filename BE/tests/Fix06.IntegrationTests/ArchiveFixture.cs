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
            Path.Join(Path.GetTempPath(), Guid.NewGuid().ToString("N")),
            [],
            [],
            TimeProvider.System
        );
        using var cache = new TemporaryChatStore(new FixtureClock(settled), policy);
        LocalRetention At(DateTimeOffset at) =>
            new(db, policy, new FixtureClock(at), storage, sources, archive, [cache]);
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
        await TestChatAsync(db, At(settled), settled, check, cache);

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
    }

    private static async Task TestChatAsync(
        WorkflowDbContext db,
        LocalRetention retention,
        DateTimeOffset now,
        Action<bool, string> check,
        TemporaryChatStore cache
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
    }
}
