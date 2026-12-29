using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.Features.Documents;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Infrastructure.Integrations;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Caps.Workflow.Infrastructure.Persistence;

public sealed class DisputeAccessRetentionWorker(
    IServiceScopeFactory scopes,
    IConfiguration configuration,
    TimeProvider clock,
    ILogger<DisputeAccessRetentionWorker> logger
) : BackgroundService
{
    private static readonly string[] FileAccessActions =
    [
        "OPEN_REDACTED_SUMMARY",
        "OPEN_IMAGE_PREVIEW",
        "DENY_IMAGE_PREVIEW",
        "IMAGE_PREVIEW_READ_FAILED",
        "ALLOW_ORIGINAL",
        "DENY_ORIGINAL",
        "ORIGINAL_PREPARED",
        "ORIGINAL_READ_FAILED",
        "SERVER_WRITE_COMPLETED",
        "SEND_FAILED",
        "SEND_INTERRUPTED",
    ];

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1), clock);
        do
        {
            if (!configuration.GetValue<bool>("SensitiveAudit:RetentionEnabled"))
            {
                continue;
            }
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var services = scope.ServiceProvider;
                var deleted = await PurgeAsync(
                    services.GetRequiredService<WorkflowDbContext>(),
                    clock.GetUtcNow(),
                    configuration,
                    services.GetRequiredService<BillingServiceClient>(),
                    stoppingToken,
                    services.GetService<IBusinessErasure>()
                );
                if (deleted > 0)
                {
                    logger.LogInformation(
                        "Removed {Count} expired dispute access records.",
                        deleted
                    );
                }
            }
            catch (Exception error) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogError(
                    "Dispute access retention failed ({FailureType}).",
                    error.GetType().Name
                );
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    public static async Task<int> PurgeAsync(
        WorkflowDbContext db,
        DateTimeOffset now,
        IConfiguration configuration,
        BillingServiceClient billing,
        CancellationToken ct,
        IBusinessErasure? erasure = null
    )
    {
        bool Held(Guid id) =>
            configuration
                .GetSection("SensitiveAudit:HeldRecordIds")
                .GetChildren()
                .Any(entry => !Guid.TryParse(entry.Value, out var held) || held == id);

        var events = db.Set<DisputeFileEvent>();
        var published = events.Where(entry =>
            FileAccessActions.Contains(entry.Action)
            && !db.EventOutbox.Any(queued => queued.Id == entry.Id && queued.SentAt == null)
        );
        var completed = db.ReviewCases.Where(c =>
            c.CompletedAt != null
            && c.CompletedAt <= now
            && !ReviewCase.OpenStatuses.Contains(c.Status)
        );

        // Only a coarse filter: the anniversary of Feb 29 can fall on Feb 28.
        var latestCandidate = now.AddYears(-ArchiveWindow.MinimumYears).AddDays(1);
        var candidates = completed.Where(c =>
            db.ReviewDisputes.Any(d =>
                d.ReviewCaseId == c.Id
                && d.ClosedAt <= latestCandidate
                && published.Any(entry => entry.DisputeId == d.Id)
            )
            && !db.ReviewDisputes.Any(d =>
                d.ReviewCaseId == c.Id
                && (
                    d.ClosedAt == null
                    || d.ClosedAt > latestCandidate
                    || d.Status == ReviewDispute.Open
                )
            )
        );

        const int limit = 1000;
        var removed = 0;
        Guid? cursor = null;
        while (removed < limit)
        {
            // Page by case, so unavailable settlements cannot block later eligible entries.
            var remaining = cursor is { } after
                ? candidates.Where(c => c.Id.CompareTo(after) > 0)
                : candidates;
            var page = await remaining
                .OrderBy(c => c.Id)
                .Select(c => new
                {
                    c.Id,
                    c.DocumentId,
                    c.CreatedAt,
                })
                .Take(100)
                .ToListAsync(ct);
            if (page.Count == 0)
                break;
            cursor = page[^1].Id;
            foreach (var item in page)
            {
                var id = item.Id;
                if (Held(id))
                    continue;

                // Never hold a database lock across a service call.
                var settled = await billing.SettlementAsync(id, ct);
                if (settled is null || settled < item.CreatedAt || settled > latestCandidate)
                    continue;

                await using var transaction = await db.Database.BeginTransactionAsync(ct);
                if (erasure is not null)
                {
                    // Serialize with BusinessErasure.WithLockAsync before inspecting the local hold journal.
                    await db.Database.ExecuteSqlInterpolatedAsync(
                        $"SELECT id FROM workspace.document WHERE id={item.DocumentId} FOR UPDATE",
                        ct
                    );
                    if (await erasure.HasCaseHoldAsync(id, ct))
                        continue;
                }
                await db.Database.ExecuteSqlInterpolatedAsync(
                    $"SELECT id FROM review.review_case WHERE id={id} FOR UPDATE",
                    ct
                );
                await db.Database.ExecuteSqlInterpolatedAsync(
                    $"SELECT id FROM review.review_dispute WHERE review_case_id={id} FOR UPDATE",
                    ct
                );
                if (
                    !await completed.AnyAsync(
                        c => c.Id == id && c.DocumentId == item.DocumentId,
                        ct
                    )
                )
                {
                    continue;
                }

                var disputes = db.ReviewDisputes.Where(d => d.ReviewCaseId == id);
                var closures = await disputes
                    .Select(d =>
                        d.Status == ReviewDispute.Resolved || d.Status == ReviewDispute.Withdrawn
                            ? d.ClosedAt
                            : null
                    )
                    .ToListAsync(ct);
                var last = ArchiveWindow.LastClosure(closures);
                var deadline = ArchiveWindow.EvidenceUntil(settled, last);
                if (deadline is null || deadline > now || Held(id))
                    continue;

                var batch = published
                    .Where(entry => disputes.Any(d => d.Id == entry.DisputeId))
                    .OrderBy(entry => entry.At)
                    .ThenBy(entry => entry.Id)
                    .Take(limit - removed)
                    .Select(entry => entry.Id);
                removed += await events
                    .Where(entry => batch.Contains(entry.Id))
                    .ExecuteDeleteAsync(ct);
                await transaction.CommitAsync(ct);
                if (removed == limit)
                    break;
            }
        }
        return removed;
    }
}
