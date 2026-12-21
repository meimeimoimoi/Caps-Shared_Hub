using Caps.Common.Persistence;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Features.Checklists;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Jobs;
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
    .AddSingleton(new WorkflowContentProtection(new EphemeralDataProtectionProvider()))
    .AddSingleton<IReviewCaseEvents>(events)
    .AddDbContext<WorkflowDbContext>(o =>
        o.UseNpgsql(
            connection,
            n => n.MigrationsHistoryTable("__EFMigrationsHistory_Workflow", "workspace")
        )
    )
    .BuildServiceProvider();

// The expiry step has no handler registered here: the job logs and skips it, which these checks do not need
var job = ActivatorUtilities.CreateInstance<ReviewCaseExpiryJob>(services);

await using (var scope = services.CreateAsyncScope())
{
    var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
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

Console.WriteLine($"{passed} checks passed.");

/// <summary>Records the reminders the job asks for; the other events are not under test.</summary>
sealed class RecordingEvents : IReviewCaseEvents
{
    public List<(Guid Id, Guid ExpertUserId, string? Email)> ResponseDue { get; } = [];
    public List<(Guid Id, Guid RequesterUserId, string? Email)> AcceptanceDue { get; } = [];

    public Task RequestedAsync(ReviewCase reviewCase, CancellationToken ct) => Task.CompletedTask;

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
