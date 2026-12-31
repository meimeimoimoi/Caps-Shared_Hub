using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Common.Persistence;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Application.Features.Checklists;
using Caps.Workflow.Application.Features.Claims;
using Caps.Workflow.Application.Features.ReviewCases;
using Caps.Workflow.Application.Features.Templates;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Jobs;
using Caps.Workflow.Infrastructure.Messaging;
using Caps.Workflow.Infrastructure.Persistence;
using Caps.Workflow.Infrastructure.Persistence.Repositories;
using Caps.Workflow.Infrastructure.Security;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

if (args is ["--synthetic-erasure"])
{
    await DocumentErasureScenario.RunAsync();
    return;
}

if (args is ["--business-erasure-seed"])
{
    await BusinessErasureSeed.RunAsync();
    return;
}

if (args is ["--business-erasure-legacy-seed"])
{
    await BusinessErasureSeed.RunAsync(legacy: true);
    return;
}

if (args is ["--business-erasure-legacy-probe", var documentId, var caseId])
{
    await BusinessErasureSeed.ProbeLegacyAsync(Guid.Parse(documentId), Guid.Parse(caseId));
    return;
}

if (args is ["--business-erasure-probe", var sourceId, var extraId])
{
    await BusinessErasureSeed.ProbeAsync(Guid.Parse(sourceId), Guid.Parse(extraId));
    return;
}

if (args is ["--business-erasure-replay", var journal])
{
    await BusinessErasureSeed.ReplayAsync(journal);
    return;
}

if (args is ["--fix04-dispute-seed"])
{
    await DisputeSettlementSeed.RunAsync();
    return;
}

// Runs the expiry job's raw SQL against a real Postgres (PR #142 broke its RETURNING columns, which no unit test sees).
var connection =
    Environment.GetEnvironmentVariable("WORKFLOW_TEST_CONNECTION")
    ?? throw new Exception("WORKFLOW_TEST_CONNECTION required.");
if (!new Npgsql.NpgsqlConnectionStringBuilder(connection).Database!.EndsWith("_test"))
    throw new Exception("Use a dedicated database ending _test.");

var passed = 0;
void Check(bool condition, string description)
{
    if (!condition)
        throw new Exception("FAIL: " + description);
    Console.WriteLine("PASS: " + description);
    passed++;
}

var events = new RecordingEvents();
var services = new ServiceCollection()
    .AddLogging(x => x.AddConsole().SetMinimumLevel(LogLevel.Warning))
    .AddSingleton(TimeProvider.System)
    // Kept between runs: a reused local test database still holds rows protected by an earlier run (CI starts empty).
    // Same application name as the service, so a workflow host given this key ring reads the test rows too
    .AddSingleton(
        new WorkflowContentProtection(
            DataProtectionProvider.Create(
                new DirectoryInfo(
                    Environment.GetEnvironmentVariable("WORKFLOW_TEST_KEYS")
                        ?? Path.Combine(Path.GetTempPath(), "caps-workflow-test-keys")
                ),
                builder => builder.SetApplicationName("caps-workflow-content")
            )
        )
    )
    .AddSingleton(WorkCalendar.WeekendsOnly)
    .AddSingleton<IReviewCaseEvents>(events)
    .AddDbContext<WorkflowDbContext>(o =>
        o.UseNpgsql(
            connection,
            n => n.MigrationsHistoryTable("__EFMigrationsHistory_Workflow", "workspace")
        )
    )
    // No billing here: a case whose expiry moves money fails, the job logs it and goes on
    .AddScoped<ICommandHandler<ExpireReviewCaseCommand>>(x =>
    {
        var db = x.GetRequiredService<WorkflowDbContext>();
        return new ExpireReviewCaseHandler(
            new ReviewCaseRepository(db),
            new InfoRequestRepository(db),
            new ReviewDisputeRepository(db),
            null!,
            null!,
            new EasyPayReports(new ExpertReportRepository(db), null!, events, TimeProvider.System),
            events,
            new EfUnitOfWork<WorkflowDbContext>(db),
            TimeProvider.System
        );
    })
    .AddScoped<ICommandHandler<StartClaimNegotiationCommand>>(x =>
    {
        var db = x.GetRequiredService<WorkflowDbContext>();
        return new StartClaimNegotiationHandler(
            new ReviewCaseRepository(db),
            new CompensationClaimRepository(db),
            events,
            new EfUnitOfWork<WorkflowDbContext>(db),
            TimeProvider.System
        );
    })
    .BuildServiceProvider();

var job = ActivatorUtilities.CreateInstance<ReviewCaseExpiryJob>(services);

await using (var scope = services.CreateAsyncScope())
{
    var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
    // Only seed a pristine test database. Never downgrade an existing installation.
    if (!(await db.Database.GetAppliedMigrationsAsync()).Any())
    {
        await db.Database.MigrateAsync("20261217054554_TemplateExpertFields");
        var maker = Guid.NewGuid();
        var legacy = Template.Create(
            $"L{Guid.NewGuid():N}"[..16],
            "Legacy",
            null,
            DateTimeOffset.UtcNow
        );
        legacy.SetExpertFields(["AUDIT"]);
        var papers = ReviewChecklist.SaveDraft(
            null,
            legacy.Code,
            2026,
            [new("BOOK", "Book", ChecklistLevel.Required, "purpose", "basis")],
            maker,
            DateTimeOffset.UtcNow
        );
        papers.Publish(null, maker, DateTimeOffset.UtcNow);
        db.Add(legacy);
        db.Add(papers);
        await db.SaveChangesAsync();
        var version = Guid.NewGuid();
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"""
            INSERT INTO workspace.template_version (id,template_id,version_no,field_schema,status,tax_year,created_by)
            VALUES ({version},{legacy.Id},1,'[]','PUBLISHED',2026,{maker})
            """
        );
        await db.Database.MigrateAsync();
        db.ChangeTracker.Clear();
        var migrated = await db.TemplateVersions.AsNoTracking().SingleAsync(v => v.Id == version);
        Check(
            migrated.Proposal?.ChecklistId == papers.Id
                && migrated.Proposal.Items!.SequenceEqual(papers.Items)
                && migrated.Proposal.DecidedBy == null
                && migrated.Proposal.DecidedAt == null,
            "legacy approved papers are linked without fabricating an approval"
        );
    }
    await db.Database.MigrateAsync();
}

var now = DateTimeOffset.UtcNow;
var expertProfile = Guid.NewGuid();
var expertUser = Guid.NewGuid();
var client = Guid.NewGuid();
var offer = new ReviewOffer(
    expertProfile,
    expertUser,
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
ReviewCase NewCase() =>
    ReviewCase
        .Request(
            client,
            "client@caps.test",
            Guid.NewGuid(),
            Guid.NewGuid(),
            offer,
            "Check",
            null,
            ReviewCase.ContractVersion,
            now
        )
        .Case;

// Waiting for the expert, 1 hour before the response deadline: the expert reminder is due
var waiting = NewCase();
waiting.ConfirmPayment(now);

// Delivered, 1 hour before the acceptance deadline: the client reminder is due
var delivered = NewCase();
delivered.ConfirmPayment(now);
delivered.Accept(expertProfile, expertUser, now);
delivered.Deliver(
    expertProfile,
    expertUser,
    ReviewCase.Verified,
    "Done",
    null,
    ["Art. 9"],
    true,
    now
);

await using (var scope = services.CreateAsyncScope())
{
    var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
    await db.Database.OpenConnectionAsync();
    // The cases point at documents this test does not create; skip foreign key checks for the seed only
    await db.Database.ExecuteSqlRawAsync("SET session_replication_role = replica");
    db.ReviewCases.AddRange(waiting, delivered);
    await db.SaveChangesAsync();
    var soon = now.AddHours(1);
    await db.Database.ExecuteSqlAsync(
        $"UPDATE review.review_case SET response_deadline = {soon} WHERE id = {waiting.Id}"
    );
    await db.Database.ExecuteSqlAsync(
        $"UPDATE review.review_case SET acceptance_deadline = {soon}, reminder_sent_at = NULL WHERE id = {delivered.Id}"
    );
}

await job.RunOnceAsync(CancellationToken.None);

var expertReminder = events.ResponseDue.SingleOrDefault(x => x.Id == waiting.Id);
Check(expertReminder != default, "the expert is reminded before the response deadline");
Check(expertReminder.Email == "expert@caps.test", "the reminder carries the expert's email");
Check(expertReminder.ExpertUserId == expertUser, "the reminder goes to the case's expert");
var clientReminder = events.AcceptanceDue.SingleOrDefault(x => x.Id == delivered.Id);
Check(clientReminder != default, "the client is reminded before the acceptance deadline");
Check(clientReminder.RequesterUserId == client, "the acceptance reminder goes to the client");
Check(
    clientReminder.Email == "client@caps.test",
    "the acceptance reminder carries the client's email"
);

var before = events.ResponseDue.Count + events.AcceptanceDue.Count;
await job.RunOnceAsync(CancellationToken.None);
Check(
    events.ResponseDue.Count + events.AcceptanceDue.Count == before,
    "a second run does not remind the same cases again"
);

// Publishing retires the old version in the same save; the one-published-version index must accept that order
await using (var scope = services.CreateAsyncScope())
{
    var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
    await db.ReviewChecklists.ExecuteDeleteAsync();
    var rows = new[]
    {
        new ChecklistItem("LEDGER", "Sổ cái", ChecklistLevel.Required, "Compare", "Proposal"),
    };
    // A checklist belongs to a template, and this database outlives one run
    var template = Template.Create($"T{Guid.NewGuid():N}"[..16], "Tax return", null, now);
    db.Add(template);
    ReviewChecklist? previous = null;
    for (var i = 0; i < 3; i++)
    {
        var next = ReviewChecklist.SaveDraft(previous, template.Code, 2026, rows, client, now);
        db.Add(next);
        await db.SaveChangesAsync();
        next.Publish(previous, client, now);
        await db.SaveChangesAsync();
        previous = next;
    }
    db.ChangeTracker.Clear();
    var saved = await db.ReviewChecklists.SingleAsync(x => x.Status == "PUBLISHED");
    Check(
        saved.VersionNo == 3 && saved.Items.Single().Name == "Sổ cái",
        "publishing a checklist leaves one published version, rows intact"
    );

    // A save that starts while a publish is still open must wait for it, then leave the published rows alone
    var draft = ReviewChecklist.SaveDraft(saved, saved.DocumentType, 2026, rows, client, now);
    db.Add(draft);
    await db.SaveChangesAsync();
    db.ChangeTracker.Clear();

    await using var publishing = await db.Database.BeginTransactionAsync();
    var locked = await new ReviewChecklistRepository(db).FindForUpdateAsync(draft.Id, default);
    var current = await db.ReviewChecklists.SingleAsync(x => x.Status == "PUBLISHED");
    locked!.Publish(current, client, now);
    await db.SaveChangesAsync();

    await using var otherScope = services.CreateAsyncScope();
    var otherDb = otherScope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
    var saving = new SaveReviewChecklistDraftHandler(
        new ReviewChecklistRepository(otherDb),
        new TemplateRepository(otherDb),
        new EfUnitOfWork<WorkflowDbContext>(otherDb),
        TimeProvider.System
    ).HandleAsync(
        new(client, draft.DocumentType, 2026, [rows[0] with { Name = "Changed" }]),
        default
    );
    await Task.Delay(500);
    var waited = !saving.IsCompleted;
    await publishing.CommitAsync();
    var nextDraft = await saving;

    db.ChangeTracker.Clear();
    var published = await db.ReviewChecklists.SingleAsync(x => x.Status == "PUBLISHED");
    Check(
        waited
            && published.Id == draft.Id
            && published.Items.Single().Name == "Sổ cái"
            && nextDraft is { VersionNo: 5, Status: "DRAFT" },
        "a save during a publish waits and starts the next version"
    );
}

// Exercise real row locks and the publication transaction, including duplicate decisions in separate sessions.
await using (var scope = services.CreateAsyncScope())
{
    var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
    var repo = new TemplateRepository(db);
    var originalCases = await db
        .ReviewCases.AsNoTracking()
        .OrderBy(c => c.Id)
        .Select(c => new
        {
            c.Id,
            c.Fee,
            c.Status,
            c.Dossier,
        })
        .ToListAsync();
    var unit = new EfUnitOfWork<WorkflowDbContext>(db);
    var save = new SaveTemplateDraftHandler(repo, unit, TimeProvider.System);
    var submit = new SubmitTemplateHandler(
        repo,
        unit,
        new TemplateApprovalEvents(db),
        TimeProvider.System
    );
    var checker = Guid.NewGuid();
    // Submitting needs a Word layout, but these checks are about locks and the outbox: the file is never read back
    IObjectStorage noFiles = null!;
    var inspector = new UnreadFileInspector();
    var code = $"T-{Guid.NewGuid():N}"[..16];
    const string schema = """[{"id":"taxYear","type":"year","label":"Year"}]""";
    var create = new SaveTemplateDraftCommand(
        client,
        code,
        "Original",
        null,
        schema,
        2026,
        ExpertFields: ["AUDIT"],
        RequiresChecklist: true,
        Items: [new("LEDGER", "Ledger", ChecklistLevel.Required, "purpose", "basis")]
    );
    var draft = await save.HandleAsync(create, default);
    var id = Guid.Parse(draft.TemplateId);
    var layout = (await repo.FindLatestVersionAsync(id, default))!;
    layout.AttachFile(MinimalDocx(), client);
    await unit.SaveChangesAsync(default);
    var draftRevision = layout.Revision;
    db.ChangeTracker.Clear();
    try
    {
        await new SetTemplateActiveHandler(
            repo,
            unit,
            noFiles,
            inspector,
            new TemplateApprovalEvents(db),
            TimeProvider.System
        ).HandleAsync(new(id, true), default);
        throw new Exception("Activation bypassed review");
    }
    catch (AppException ex) when (ex.Code == "TEMPLATE_CHANGED")
    {
        Check(true, "activation cannot release a draft");
    }
    var pending = await submit.HandleAsync(new(client, id, draftRevision), default);
    db.ChangeTracker.Clear();
    async Task<bool> Approve(Guid revision)
    {
        await using var session = services.CreateAsyncScope();
        var context = session.ServiceProvider.GetRequiredService<WorkflowDbContext>();
        var handler = new DecideTemplateHandler(
            new TemplateRepository(context),
            new ReviewChecklistRepository(context),
            new EfUnitOfWork<WorkflowDbContext>(context),
            new TemplateApprovalEvents(context),
            TimeProvider.System,
            noFiles,
            inspector
        );
        try
        {
            await handler.HandleAsync(new(checker, id, revision, "APPROVE", null), default);
            return true;
        }
        catch (AppException ex) when (ex.Code == "TEMPLATE_CHANGED")
        {
            return false;
        }
    }
    var count = await db.EventOutbox.CountAsync();
    var results = await Task.WhenAll(Approve(pending.Revision), Approve(pending.Revision));
    Check(
        results.Count(x => x) == 1 && await db.EventOutbox.CountAsync() == count + 3,
        "only one approval, audit, refresh and decision notification across two sessions"
    );
    var released = (await repo.FindPublishedAsync(id, default))!;
    var list = await db.ReviewChecklists.SingleAsync(x => x.DocumentType == code);
    Check(
        list.Status == "PUBLISHED" && released.Proposal!.ChecklistId == list.Id,
        "published checklist belongs to the approved version"
    );
    db.ChangeTracker.Clear();
    var update = await save.HandleAsync(
        create with
        {
            ExpectedRevision = released.Revision,
            KeepFile = true,
            Name = "Updated",
            RequiresChecklist = false,
            Items = null,
        },
        default
    );
    var second = await submit.HandleAsync(new(client, id, update.Revision), default);
    db.ChangeTracker.Clear();
    Check(
        (await repo.FindPublishedAsync(id, default))!.Template.Name == "Original",
        "pending edits leave published template untouched"
    );
    Check(
        await Approve(second.Revision)
            && !await db.ReviewChecklists.AnyAsync(x =>
                x.DocumentType == code && x.Status == "PUBLISHED"
            )
            && (await repo.FindPublishedAsync(id, default))!.Proposal!.RequiresChecklist == false,
        "explicit checklist removal retires old papers on approval"
    );
    await new SetTemplateActiveHandler(
        repo,
        unit,
        noFiles,
        inspector,
        new TemplateApprovalEvents(db),
        TimeProvider.System
    ).HandleAsync(new(id, false), default);
    var afterApproval = await db
        .ReviewCases.AsNoTracking()
        .OrderBy(c => c.Id)
        .Select(c => new
        {
            c.Id,
            c.Fee,
            c.Status,
            c.Dossier,
        })
        .ToListAsync();
    Check(
        originalCases.Count > 0
            && System.Text.Json.JsonSerializer.Serialize(originalCases)
                == System.Text.Json.JsonSerializer.Serialize(afterApproval),
        "existing review cases retain their price, status and dossier"
    );
    Check(
        await repo.FindPublishedAsync(id, default) == null
            && (await repo.FindWithVersionsAsync(id, default))!.Versions.Any(v =>
                v.Status == "PUBLISHED"
            ),
        "suspension prevents new drafts while preserving the review version"
    );
}

// The client's answer, the expert's delivery and fix: one reminder per deadline, again when the deadline moved
await using (var scope = services.CreateAsyncScope())
{
    var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
    await db.Database.OpenConnectionAsync();
    await db.Database.ExecuteSqlRawAsync("SET session_replication_role = replica");
    ReviewCase Accepted()
    {
        var reviewCase = NewCase();
        reviewCase.ConfirmPayment(now);
        reviewCase.Accept(expertProfile, expertUser, now);
        return reviewCase;
    }
    var calendar = services.GetRequiredService<WorkCalendar>();
    var (working, asked, early) = (Accepted(), Accepted(), Accepted());
    db.AddRange(working, asked, early);
    db.Add(asked.RequestInformation(expertProfile, expertUser, "Which year?", now).Request);
    await db.SaveChangesAsync();
    // The reminder to accept the request was sent long before, and must not swallow these
    await db.Database.ExecuteSqlAsync(
        $"UPDATE review.review_case SET accepted_at = {now.AddDays(-5)}, delivery_deadline = {calendar.AddWorkingHours(now, 13)}, reminder_sent_at = {now.AddDays(-5)} WHERE id = {working.Id}"
    );
    await db.Database.ExecuteSqlAsync(
        $"UPDATE review.info_request SET due_at = {now.AddHours(11)} WHERE review_case_id = {asked.Id}"
    );
    await db.Database.ExecuteSqlAsync(
        $"UPDATE review.review_case SET delivery_deadline = {calendar.AddWorkingHours(now, 15)} WHERE id = {early.Id}"
    );
    await job.RunOnceAsync(CancellationToken.None);
    await job.RunOnceAsync(CancellationToken.None);
    Check(
        events.WorkDue.Count(x => x == (working.Id, "IN_REVIEW", expertUser, "expert@caps.test"))
            == 1
            && events.WorkDue.Count(x =>
                x == (asked.Id, "AWAITING_USER_INFORMATION", client, "client@caps.test")
            ) == 1
            && events.WorkDue.All(x => x.Id != early.Id),
        "each party is reminded once of the work they owe, and not too early"
    );
    // An extension: the mark now lies before the new deadline's reminder window
    await db.Database.ExecuteSqlAsync(
        $"UPDATE review.review_case SET reminder_sent_at = {now.AddDays(-5)} WHERE id = {working.Id}"
    );
    await job.RunOnceAsync(CancellationToken.None);
    Check(events.WorkDue.Count(x => x.Id == working.Id) == 2, "a moved deadline is reminded again");
}

// Endings paid without a result are found per kind, inside the window and for this expert only
await using (var scope = services.CreateAsyncScope())
{
    var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
    await db.Database.OpenConnectionAsync();
    await db.Database.ExecuteSqlRawAsync("SET session_replication_role = replica");
    ReviewCase Accepted()
    {
        var reviewCase = NewCase();
        reviewCase.ConfirmPayment(now);
        reviewCase.Accept(expertProfile, expertUser, now);
        return reviewCase;
    }
    ReviewCase Delivered(string result)
    {
        var reviewCase = Accepted();
        reviewCase.Deliver(
            expertProfile,
            expertUser,
            result,
            "Result",
            result == ReviewCase.CannotVerify ? "The ledger is missing" : null,
            ["Article 9, CIT Law"],
            true,
            now
        );
        reviewCase.Confirm(client, now);
        return reviewCase;
    }
    var silent = Accepted();
    var question = silent.RequestInformation(expertProfile, expertUser, "Which year?", now).Request;
    var (unverified, verified) = (
        Delivered(ReviewCase.CannotVerify),
        Delivered(ReviewCase.Verified)
    );
    silent.TerminateForNoResponse(question, now.AddDays(10));
    db.AddRange(silent, question, unverified, verified);
    await db.SaveChangesAsync();
    var reports = new ExpertReportRepository(db);
    Task<IReadOnlyList<Guid>> PaidAsync(Guid expert, string kind, DateTimeOffset since) =>
        reports.ListEasyPaidAsync(expert, kind, since, CancellationToken.None);
    var since = now.AddDays(-ReviewCase.EasyPayDays);
    var silences = await PaidAsync(expertUser, ReviewCase.UserNonResponse, since);
    var unverifieds = await PaidAsync(expertUser, ReviewCase.CannotVerify, since);
    Check(
        silences.Contains(silent.Id)
            && !silences.Contains(unverified.Id)
            && unverifieds.Contains(unverified.Id)
            && !unverifieds.Contains(verified.Id)
            && (await PaidAsync(expertUser, ReviewCase.CannotVerify, now.AddDays(30))).Count == 0
            && (await PaidAsync(Guid.NewGuid(), ReviewCase.CannotVerify, since)).Count == 0,
        "cases paid without a result are found per kind, window and expert"
    );

    // One report from the client and one from the system fit on a case; a second from the client does not
    const string reason = "The expert did nothing at all";
    var (bySystem, byClient) = (
        unverified.ReportEasyPay([], now),
        unverified.ReportExpert(client, reason, now)
    );
    reports.Add(bySystem);
    reports.Add(byClient);
    await db.SaveChangesAsync();
    var refused = false;
    reports.Add(unverified.ReportExpert(client, reason, now));
    try
    {
        await db.SaveChangesAsync();
    }
    catch (DbUpdateException)
    {
        refused = true;
    }
    db.ChangeTracker.Clear();
    var found = await reports.FindAsync(unverified.Id, bySystem.Id, CancellationToken.None);
    Check(
        refused
            && found?.ReporterUserId == Guid.Empty
            && await reports.ExistsAsync(unverified.Id, client, CancellationToken.None)
            && !await reports.ExistsAsync(verified.Id, client, CancellationToken.None),
        "the client and the system can each report a case once"
    );
}

// One fix round: three locked versions, and a fix request left unanswered goes to a system admin
await using (var scope = services.CreateAsyncScope())
{
    var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
    ReviewCase OnDocument(Document document) =>
        ReviewCase
            .Request(
                client,
                "client@caps.test",
                document.Id,
                document.Versions.Single().Id,
                offer,
                "Check",
                null,
                ReviewCase.ContractVersion,
                now
            )
            .Case;
    Document Uploaded() =>
        Document.Upload(
            client,
            "Tax return",
            new DateOnly(2025, 1, 1),
            new DateOnly(2025, 12, 31),
            "return.pdf",
            "%PDF-"u8.ToArray(),
            now
        );
    async Task SaveAsync(ReviewStatusHistory history)
    {
        db.Add(history);
        await db.SaveChangesAsync();
    }

    var (document, ignored) = (Uploaded(), Uploaded());
    db.AddRange(document, ignored);
    await db.SaveChangesAsync();
    var (fixedCase, unanswered) = (OnDocument(document), OnDocument(ignored));
    db.AddRange(fixedCase, unanswered);
    await db.SaveChangesAsync();
    foreach (var reviewCase in new[] { fixedCase, unanswered })
    {
        await SaveAsync(reviewCase.ConfirmPayment(now));
        await SaveAsync(reviewCase.Accept(expertProfile, expertUser, now));
        await SaveAsync(
            reviewCase.Deliver(
                expertProfile,
                expertUser,
                ReviewCase.Verified,
                "First",
                null,
                ["Art. 9"],
                true,
                now,
                revisedContent: """{"b": 1.50, "a": "Thuế"}"""
            )
        );
        await SaveAsync(reviewCase.RequestFix(client, ["Line 3 is wrong"], now));
    }
    await SaveAsync(
        fixedCase.Deliver(
            expertProfile,
            expertUser,
            ReviewCase.Verified,
            "Second",
            null,
            ["Art. 9"],
            true,
            now,
            revisedContent: """{"b": 2, "a": "Thuế"}""",
            fixReplies: [new(true, "Corrected")]
        )
    );
    await db.Database.ExecuteSqlAsync(
        $"UPDATE review.review_case SET acceptance_deadline = {now.AddHours(1)}, reminder_sent_at = {now.AddMinutes(-1)} WHERE id = {fixedCase.Id}"
    );
    await db.Database.ExecuteSqlAsync(
        $"UPDATE review.review_case SET fix_deadline = {now.AddMinutes(-1)} WHERE id = {unanswered.Id}"
    );
    db.ChangeTracker.Clear();

    var versions = await db
        .DocumentVersions.Where(x => x.DocumentId == document.Id)
        .OrderBy(x => x.VersionNo)
        .ToListAsync();
    Check(
        versions.Count == 3 && versions.All(x => x.IsImmutable),
        "the original, the first delivery and the fixed delivery are three locked versions"
    );
    Check(
        versions[1].HashMatches() == true && versions[2].HashMatches() == true,
        "a delivery's hash can be checked again after Postgres stored it"
    );

    await job.RunOnceAsync(CancellationToken.None);
    Check(
        events.AcceptanceDue.Count(x => x.Id == fixedCase.Id) == 1,
        "the client is reminded again to accept the fixed delivery"
    );
    var escalated = await db.ReviewCases.SingleAsync(x => x.Id == unanswered.Id);
    var dispute = await db.Set<ReviewDispute>().SingleAsync(x => x.ReviewCaseId == unanswered.Id);
    Check(
        escalated.Status == ReviewCaseStatus.Disputed
            && dispute.Reason == ReviewDispute.FixNotDelivered,
        "a fix request left unanswered becomes a dispute"
    );

    var accepted = await db.ReviewCases.SingleAsync(x => x.Id == fixedCase.Id);
    await SaveAsync(accepted.Confirm(client, now));
    db.ChangeTracker.Clear();
    var verified = await db.Documents.SingleAsync(x => x.Id == document.Id);
    Check(
        verified.VerifiedVersionId == versions[2].Id,
        "the client keeps the fixed delivery as the verified version"
    );

    // A compensation claim: a refused one leaves room for another, a running one does not
    var claims = new CompensationClaimRepository(db);
    var settled = await db.ReviewCases.SingleAsync(x => x.Id == fixedCase.Id);
    // Months later the client has already started a new draft of the same document
    db.DocumentVersions.Add(
        new DocumentVersion
        {
            DocumentId = document.Id,
            VersionNo = 4,
            VersionType = "USER_DRAFT",
            Content = "{}",
            ContentHash = "x",
            CreatedBy = client,
            CreatedAt = now.AddMinutes(1),
        }
    );
    await db.SaveChangesAsync();
    var cases = new ReviewCaseRepository(db);
    var settledAt = await cases.FindLastStatusAtAsync(settled.Id, CancellationToken.None);
    CompensationClaim Claim(byte[] file, CompensationClaim? latest)
    {
        var (claim, paper, history) = settled.SubmitClaim(
            client,
            "Fined",
            new(1_000_000, 0, 0),
            "decision.pdf",
            file,
            latest,
            now.AddMinutes(file.Length)
        );
        db.AddRange(paper, claim, history);
        return claim;
    }
    var refused = Claim("%PDF-1"u8.ToArray(), null);
    await SaveAsync(settled.CheckClaim(refused, Guid.NewGuid(), false, "Unsigned", now));
    var running = Claim("%PDF-12"u8.ToArray(), refused);
    await SaveAsync(settled.CheckClaim(running, Guid.NewGuid(), true, null, now));
    db.ChangeTracker.Clear();
    Check(
        (await claims.FindLatestAsync(settled.Id, CancellationToken.None))!.Id == running.Id
            && (await db.ReviewCases.SingleAsync(x => x.Id == settled.Id)).ClaimOpen,
        "a refused claim can be sent again and the accepted one opens the case's files"
    );
    Check(
        await claims.CountRejectedAsync(settled.Id, CancellationToken.None) == 1,
        "only the refused claim counts toward the limit of refused claims"
    );
    var elsewhere = await claims.ListOthersAsync(NewCase(), CancellationToken.None);
    var own = await claims.ListOthersAsync(settled, CancellationToken.None);
    Check(
        elsewhere.Any(x => x.Claim.Id == running.Id)
            && elsewhere.All(x => x.Claim.Id != refused.Id)
            && own.All(x => x.Claim.Id != running.Id),
        "the client's running claim shows on their other cases, not a refused one nor the case's own"
    );
    Check(
        (await db.Documents.SingleAsync(x => x.Id == document.Id)).Status == "DRAFT",
        "a claim does not mark the client's newer draft as verified"
    );
    Check(
        await cases.FindLastStatusAtAsync(settled.Id, CancellationToken.None) == settledAt,
        "a claim does not move the date the case was settled"
    );
    var open = await claims.ListAsync(true, CancellationToken.None);
    var ended = await claims.ListAsync(false, CancellationToken.None);
    Check(
        open.Any(x => x.Claim.Id == running.Id)
            && ended.Any(x => x.Claim.Id == refused.Id)
            && open.All(x => x.Claim.Id != refused.Id),
        "the admin queue lists running and ended claims apart"
    );

    // An expert who stays silent admits nothing: the job starts the 30 days of negotiation
    await db
        .CompensationClaims.Where(x => x.Id == running.Id)
        .ExecuteUpdateAsync(x => x.SetProperty(c => c.ReplyDueBy, now.AddMinutes(-1)));
    await job.RunOnceAsync(CancellationToken.None);
    db.ChangeTracker.Clear();
    var silentClaim = await db.CompensationClaims.SingleAsync(x => x.Id == running.Id);
    Check(
        silentClaim is { Status: CompensationClaim.Negotiating, ExpertReply: null, Agreed: null },
        "an unanswered claim goes to the negotiation without an answer"
    );

    // 2026-12-30: when the 30 days end the admin hears it once; the claim stays open for a human to close
    await db
        .CompensationClaims.Where(x => x.Id == running.Id)
        .ExecuteUpdateAsync(x => x.SetProperty(c => c.NegotiateBy, now.AddMinutes(-1)));
    await job.RunOnceAsync(CancellationToken.None);
    await job.RunOnceAsync(CancellationToken.None);
    db.ChangeTracker.Clear();
    Check(
        await db.ReviewStatusHistories.CountAsync(x =>
            x.ReviewCaseId == running.ReviewCaseId && x.ToStatus == ReviewCase.ClaimNegotiationEnded
        ) == 1
            && (await db.CompensationClaims.SingleAsync(x => x.Id == running.Id)).Status
                == CompensationClaim.Negotiating,
        "the admin is told once that a claim's 30 days ended, and the claim stays open"
    );
}

// The cases a locked expert leaves behind
await using (var scope = services.CreateAsyncScope())
{
    var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
    // The cases have no real document behind them
    await db.Database.OpenConnectionAsync();
    await db.Database.ExecuteSqlRawAsync("SET session_replication_role = replica");
    var admin = Guid.NewGuid();
    ReviewCase Running()
    {
        var reviewCase = NewCase();
        reviewCase.ConfirmPayment(now);
        reviewCase.Accept(expertProfile, expertUser, now);
        db.ReviewCases.Add(reviewCase);
        return reviewCase;
    }
    var ended = Running();
    ended.ExpireIfOverdue(now.AddDays(30));
    var stuck = Running();
    await db.SaveChangesAsync();

    var reports = new ExpertReportRepository(db);
    var left = await reports.ListStuckAsync(
        expertUser,
        ReviewCase.ClosedWhenExpertLocked,
        CancellationToken.None
    );
    stuck.CloseForLockedExpert(admin, null, now);
    await db.SaveChangesAsync();
    Check(
        left.Any(x => x.Id == stuck.Id)
            && left.All(x => x.Id != ended.Id)
            && stuck.DeclineReason == ReviewCase.ExpertLocked,
        "a locked expert's open case is found and closed with a full refund"
    );
}

Console.WriteLine($"{passed} checks passed.");

// The smallest package the attachment check calls Word: a zip with word/document.xml
static byte[] MinimalDocx()
{
    using var buffer = new MemoryStream();
    using (
        var zip = new System.IO.Compression.ZipArchive(
            buffer,
            System.IO.Compression.ZipArchiveMode.Create
        )
    )
    {
        zip.CreateEntry("word/document.xml");
    }
    return buffer.ToArray();
}

// Approval inspects the stored layout; these checks never store one, so nothing is read
sealed class UnreadFileInspector
    : Caps.Workflow.Application.Abstractions.Documents.ITemplateFileInspector
{
    public Task<byte[]> InspectAsync(
        Func<CancellationToken, Task<byte[]>> readContent,
        CancellationToken ct
    ) => Task.FromResult(Array.Empty<byte>());
}

/// <summary>Records the reminders the job asks for; the other events are not under test.</summary>
sealed class RecordingEvents : IReviewCaseEvents
{
    public List<(Guid Id, Guid ExpertUserId, string? Email)> ResponseDue { get; } = [];
    public List<(Guid Id, Guid RequesterUserId, string? Email)> AcceptanceDue { get; } = [];

    public List<(Guid Id, string Status, Guid UserId, string? Email)> WorkDue { get; } = [];

    public Task RequestedAsync(ReviewCase reviewCase, CancellationToken ct) => Task.CompletedTask;

    public Task WorkDueAsync(
        Guid reviewCaseId,
        string status,
        Guid userId,
        string? email,
        DateTimeOffset dueAt,
        CancellationToken ct
    )
    {
        WorkDue.Add((reviewCaseId, status, userId, email));
        return Task.CompletedTask;
    }

    public Task InfoRequestedAsync(
        ReviewCase reviewCase,
        InfoRequest request,
        CancellationToken ct
    ) => Task.CompletedTask;

    public Task StatusChangedAsync(
        ReviewCase reviewCase,
        ReviewStatusHistory history,
        CancellationToken ct
    ) => Task.CompletedTask;

    public Task ResponseDueAsync(
        Guid reviewCaseId,
        Guid expertUserId,
        DateTimeOffset responseDeadline,
        string? expertEmail,
        CancellationToken ct
    )
    {
        ResponseDue.Add((reviewCaseId, expertUserId, expertEmail));
        return Task.CompletedTask;
    }

    public Task AcceptanceDueAsync(
        Guid reviewCaseId,
        Guid requesterUserId,
        string? requesterEmail,
        DateTimeOffset acceptanceDeadline,
        CancellationToken ct
    )
    {
        AcceptanceDue.Add((reviewCaseId, requesterUserId, requesterEmail));
        return Task.CompletedTask;
    }
}
