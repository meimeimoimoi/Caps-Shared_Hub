using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Features.Claims;
using Caps.Workflow.Application.Features.ReviewCases;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Caps.Workflow.Infrastructure.Jobs;

/// <summary>
/// Every minute, expires the review cases whose deadline passed, each in its own scope so one failure (billing
/// down) does not stop the rest; a failed case stays overdue and the next run retries it.
/// </summary>
public sealed class ReviewCaseExpiryJob(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<ReviewCaseExpiryJob> logger
) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1), clock);
        do
        {
            await RunOnceAsync(stoppingToken);
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    /// <summary>One pass: reminders, overdue dispute alerts, then expiry. Public so the integration test can drive it.</summary>
    public async Task RunOnceAsync(CancellationToken ct)
    {
        // Each run tries every overdue case once, so a case billing keeps refusing cannot starve the others
        await RemindAsync(ct);
        await AlertOverdueDisputesAsync(ct);
        await StartNegotiationsAsync(ct);
        await RemindClaimDeadlinesAsync(ct);
        var tried = new List<Guid>();
        while (await FindOverdueAsync(tried, ct) is { Count: > 0 } batch)
        {
            foreach (var id in batch)
            {
                await ExpireAsync(id, ct);
                tried.Add(id);
            }
        }
    }

    // Claims the expert left unanswered: the parties negotiate without the answer (2026-12-21)
    private async Task StartNegotiationsAsync(CancellationToken ct)
    {
        try
        {
            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
            var now = clock.GetUtcNow();
            var unanswered = await db
                .CompensationClaims.Where(x =>
                    x.Status == CompensationClaim.AwaitingExpert && x.ReplyDueBy <= now
                )
                .Select(x => x.ReviewCaseId)
                .ToListAsync(ct);
            foreach (var id in unanswered)
            {
                using var each = scopes.CreateScope();
                await each
                    .ServiceProvider.GetRequiredService<
                        ICommandHandler<StartClaimNegotiationCommand>
                    >()
                    .HandleAsync(new(id), ct);
            }
        }
        catch (Exception e) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning(e, "Unanswered claims could not be moved on; retrying next minute.");
        }
    }

    // The admin hears once when a claim's papers were not checked in time and once when its 30 days end (2026-12-30).
    // Nothing moves: a human still checks or closes the claim. The note in the history marks it sent
    private async Task RemindClaimDeadlinesAsync(CancellationToken ct)
    {
        try
        {
            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
            var events = scope.ServiceProvider.GetRequiredService<IReviewCaseEvents>();
            var calendar = scope.ServiceProvider.GetRequiredService<WorkCalendar>();
            var now = clock.GetUtcNow();
            var open = await db
                .CompensationClaims.Where(x =>
                    x.Status == CompensationClaim.Submitted
                    || (x.Status == CompensationClaim.Negotiating && x.NegotiateBy <= now)
                )
                .ToListAsync(ct);
            foreach (var claim in open)
            {
                if (claim.PassedDeadline(now, calendar) is not { } passed)
                {
                    continue;
                }
                // A note recorded after this deadline is this claim's: an older claim's came before its own
                // ponytail: two job instances may both send one reminder; lock the claim row if that ever matters
                var sent = await db.ReviewStatusHistories.AnyAsync(
                    x =>
                        x.ReviewCaseId == claim.ReviewCaseId
                        && x.ToStatus == passed.Step
                        && x.CreatedAt >= passed.Due,
                    ct
                );
                var reviewCase = await db.ReviewCases.SingleAsync(
                    x => x.Id == claim.ReviewCaseId,
                    ct
                );
                if (sent || reviewCase.ClaimDeadlinePassed(claim, now, calendar) is not { } history)
                {
                    continue;
                }
                db.ReviewStatusHistories.Add(history);
                await events.StatusChangedAsync(reviewCase, history, ct);
                await db.SaveChangesAsync(ct);
            }
        }
        catch (Exception e) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning(
                e,
                "Claim deadline reminders could not be sent; retrying next minute."
            );
        }
    }

    // Two instances may pick the same case: the handler locks the row, so the second finds nothing overdue
    private async Task<List<Guid>> FindOverdueAsync(List<Guid> tried, CancellationToken ct)
    {
        try
        {
            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
            var now = clock.GetUtcNow();
            return await db
                .Database.SqlQuery<Guid>(
                    $"""
                    SELECT c.id AS "Value" FROM review.review_case c
                    WHERE ((c.status = {ReviewCaseStatus.AwaitingPayment} AND c.payment_deadline <= {now})
                        OR (c.status = {ReviewCaseStatus.PendingExpertResponse} AND c.response_deadline <= {now})
                        OR (c.status = {ReviewCaseStatus.AwaitingAcceptance} AND c.acceptance_deadline <= {now})
                        OR (c.status = {ReviewCaseStatus.AwaitingFix} AND c.fix_deadline <= {now})
                        -- ponytail: continuous hours end no later than working hours, so this finds a superset;
                        -- ExpireIfOverdue decides with the calendar. Store cancel_at if the re-checks ever cost
                        OR (c.status = {ReviewCaseStatus.InReview}
                            AND c.delivery_deadline + make_interval(hours => c.late_cancel_hours) <= {now})
                        OR (c.status = {ReviewCaseStatus.AwaitingUserInformation} AND EXISTS (
                            SELECT 1 FROM review.info_request r
                            WHERE r.review_case_id = c.id AND r.status = {InfoRequest.Open} AND r.due_at <= {now})))
                      AND c.id <> ALL({tried.ToArray()})
                    LIMIT 100
                    """
                )
                .ToListAsync(ct);
        }
        catch (Exception e) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning(e, "Overdue review cases could not be read; retrying next minute.");
            return [];
        }
    }

    private async Task ExpireAsync(Guid reviewCaseId, CancellationToken ct)
    {
        try
        {
            using var scope = scopes.CreateScope();
            var handler = scope.ServiceProvider.GetRequiredService<
                ICommandHandler<ExpireReviewCaseCommand>
            >();
            await handler.HandleAsync(new(reviewCaseId), ct);
        }
        catch (Exception e) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning(
                e,
                "Review case {ReviewCaseId} could not be expired; retrying next minute.",
                reviewCaseId
            );
        }
    }

    // Marks and reads the due cases in one statement, so two instances never remind the same case twice.
    private async Task RemindAsync(CancellationToken ct)
    {
        try
        {
            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
            var events = scope.ServiceProvider.GetRequiredService<IReviewCaseEvents>();
            var now = clock.GetUtcNow();
            // The mark and the outbox rows commit together: a reminder is sent exactly when its case is marked
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            var due = await db
                .Database.SqlQuery<DueReminder>(
                    $"""
                    UPDATE review.review_case SET reminder_sent_at = {now}
                    WHERE status = {ReviewCaseStatus.PendingExpertResponse}
                        AND reminder_sent_at IS NULL
                        AND response_deadline > {now}
                        AND response_deadline - make_interval(hours => {ReviewCase.ReminderHours}) <= {now}
                    RETURNING id AS "Id", expert_user_id AS "ExpertUserId", response_deadline AS "ResponseDeadline",
                        expert_email AS "ExpertEmail"
                    """
                )
                .ToListAsync(ct);
            foreach (var r in due)
            {
                await events.ResponseDueAsync(
                    r.Id,
                    r.ExpertUserId,
                    r.ResponseDeadline,
                    r.ExpertEmail,
                    ct
                );
            }
            // The same column marks the client's reminder: one sent before the delivery belongs to the expert
            var accepting = await db
                .Database.SqlQuery<DueAcceptance>(
                    $"""
                    UPDATE review.review_case SET reminder_sent_at = {now}
                    WHERE status = {ReviewCaseStatus.AwaitingAcceptance}
                        AND (reminder_sent_at IS NULL OR reminder_sent_at < COALESCE(fixed_at, delivered_at))
                        AND acceptance_deadline > {now}
                        AND acceptance_deadline - make_interval(hours => {ReviewCase.ReminderHours}) <= {now}
                    RETURNING id AS "Id", requester_user_id AS "RequesterUserId",
                        requester_email AS "RequesterEmail", acceptance_deadline AS "AcceptanceDeadline"
                    """
                )
                .ToListAsync(ct);
            foreach (var a in accepting)
            {
                await events.AcceptanceDueAsync(
                    a.Id,
                    a.RequesterUserId,
                    a.RequesterEmail,
                    a.AcceptanceDeadline,
                    ct
                );
            }

            // The client's answer, the expert's delivery or fix. The delivery window counts working hours, so the
            // reminder always comes before the last moment to report that the case cannot be completed
            var calendar = scope.ServiceProvider.GetRequiredService<WorkCalendar>();
            var deliveryDue = calendar.AddWorkingHours(now, ReviewCase.DeliveryReminderHours);
            var otherDue = now.AddHours(ReviewCase.WorkReminderHours);
            var candidates = await db
                .Database.SqlQuery<DueWork>(
                    $"""
                    WITH due AS (
                        SELECT c.id, CASE c.status
                            WHEN {ReviewCaseStatus.InReview} THEN c.delivery_deadline
                            WHEN {ReviewCaseStatus.AwaitingFix} THEN c.fix_deadline
                            ELSE (SELECT r.due_at FROM review.info_request r
                                WHERE r.review_case_id = c.id AND r.status = {InfoRequest.Open}
                                LIMIT 1) END AS due_at
                        FROM review.review_case c
                        WHERE c.status IN ({ReviewCaseStatus.InReview}, {ReviewCaseStatus.AwaitingFix},
                            {ReviewCaseStatus.AwaitingUserInformation})
                    )
                    SELECT c.id AS "Id", c.status AS "Status", due.due_at AS "DueAt",
                        c.reminder_sent_at AS "ReminderSentAt", c.accepted_at AS "AcceptedAt",
                        c.requester_user_id AS "RequesterUserId", c.requester_email AS "RequesterEmail",
                        c.expert_user_id AS "ExpertUserId", c.expert_email AS "ExpertEmail"
                    FROM review.review_case c JOIN due ON c.id = due.id
                    WHERE due.due_at > {now}
                        AND due.due_at <= CASE WHEN c.status = {ReviewCaseStatus.InReview}
                            THEN {deliveryDue} ELSE {otherDue} END
                    FOR UPDATE OF c
                    """
                )
                .ToListAsync(ct);
            // A mark inside the deadline's own reminder window means it was sent, so a deadline moved later
            // (extension, time spent waiting) is reminded again
            var working = candidates
                .Where(w =>
                {
                    var opens =
                        w.Status == ReviewCaseStatus.InReview
                            ? ReviewCase.WorkingHoursBefore(
                                w.DueAt,
                                ReviewCase.DeliveryReminderHours,
                                calendar,
                                w.AcceptedAt
                            )
                            : w.DueAt.AddHours(-ReviewCase.WorkReminderHours);
                    return opens <= now && (w.ReminderSentAt is not { } sent || sent < opens);
                })
                .ToList();
            var reminded = working.ConvertAll(w => w.Id);
            await db.Database.ExecuteSqlAsync(
                $"UPDATE review.review_case SET reminder_sent_at = {now} WHERE id = ANY({reminded})",
                ct
            );
            foreach (var w in working)
            {
                var client = w.Status == ReviewCaseStatus.AwaitingUserInformation;
                await events.WorkDueAsync(
                    w.Id,
                    w.Status,
                    client ? w.RequesterUserId : w.ExpertUserId,
                    client ? w.RequesterEmail : w.ExpertEmail,
                    w.DueAt,
                    ct
                );
            }

            // The expert's statement window: one reminder per dispute, a few hours before it ends
            var explaining = await db
                .Database.SqlQuery<DueStatement>(
                    $"""
                    UPDATE review.review_dispute d SET statement_reminder_sent_at = {now}
                    FROM review.review_case c
                    Where c.id = d.review_case_id
                        AND d.status = {ReviewDispute.Open}
                        AND d.expert_statement IS NULL
                        AND d.statement_reminder_sent_at IS NULL
                        AND d.statement_due_by > {now}
                        AND d.statement_due_by - make_interval(hours => {ReviewCase.ReminderHours}) <= {now}
                    RETURNING d.review_case_id AS "ReviewCaseId", c.expert_user_id AS "ExpertUserId",
                        d.statement_due_by AS "StatementDueBy"
                    """
                )
                .ToListAsync(ct);
            foreach (var s in explaining)
            {
                await events.StatementDueAsync(
                    s.ReviewCaseId,
                    s.ExpertUserId,
                    s.StatementDueBy,
                    ct
                );
            }
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch (Exception e) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning(e, "Response reminders could not be sent; retrying next minute.");
        }
    }

    // Marks and reads the overdue disputes in one statement, so two instances never alert the same deadline twice
    private async Task AlertOverdueDisputesAsync(CancellationToken ct)
    {
        try
        {
            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
            var events = scope.ServiceProvider.GetRequiredService<IReviewCaseEvents>();
            var now = clock.GetUtcNow();
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            // Repeats every 24 hours until decided; an extension clears the mark, so its deadline alerts as first
            var overdue = await db
                .Database.SqlQuery<OverdueDispute>(
                    $"""
                    WITH due AS (
                        SELECT review_case_id, overdue_alerted_at IS NULL AS first
                        FROM review.review_dispute
                        WHERE status = {ReviewDispute.Open}
                            AND decide_by <= {now}
                            AND (overdue_alerted_at IS NULL OR overdue_alerted_at <= {now} - interval '1 day')
                        FOR UPDATE
                    )
                    UPDATE review.review_dispute d SET overdue_alerted_at = {now}
                    FROM due, review.review_case c
                    WHERE d.review_case_id = due.review_case_id AND c.id = d.review_case_id
                    RETURNING d.review_case_id AS "ReviewCaseId", c.requester_user_id AS "RequesterUserId",
                        c.expert_user_id AS "ExpertUserId", d.decide_by AS "DecideBy",
                        d.extended AS "Extended", due.first AS "First"
                    """
                )
                .ToListAsync(ct);
            foreach (var d in overdue)
            {
                await events.DisputeOverdueAsync(
                    d.ReviewCaseId,
                    d.RequesterUserId,
                    d.ExpertUserId,
                    d.DecideBy,
                    d.Extended,
                    d.First,
                    ct
                );
            }
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch (Exception e) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning(e, "Overdue dispute alerts could not be sent; retrying next minute.");
        }
    }

    private sealed class DueReminder
    {
        public Guid Id { get; init; }
        public Guid ExpertUserId { get; init; }
        public DateTimeOffset ResponseDeadline { get; init; }
        public string? ExpertEmail { get; init; }
    }

    private sealed class DueAcceptance
    {
        public Guid Id { get; init; }
        public Guid RequesterUserId { get; init; }
        public string? RequesterEmail { get; init; }
        public DateTimeOffset AcceptanceDeadline { get; init; }
    }

    private sealed class DueWork
    {
        public Guid Id { get; init; }
        public string Status { get; init; } = default!;
        public DateTimeOffset DueAt { get; init; }
        public DateTimeOffset? AcceptedAt { get; init; }
        public DateTimeOffset? ReminderSentAt { get; init; }
        public Guid RequesterUserId { get; init; }
        public string? RequesterEmail { get; init; }
        public Guid ExpertUserId { get; init; }
        public string? ExpertEmail { get; init; }
    }

    private sealed class OverdueDispute
    {
        public Guid ReviewCaseId { get; init; }
        public Guid RequesterUserId { get; init; }
        public Guid ExpertUserId { get; init; }
        public DateTimeOffset DecideBy { get; init; }
        public bool Extended { get; init; }
        public bool First { get; init; }
    }

    private sealed class DueStatement
    {
        public Guid ReviewCaseId { get; init; }
        public Guid ExpertUserId { get; init; }
        public DateTimeOffset StatementDueBy { get; init; }
    }
}
