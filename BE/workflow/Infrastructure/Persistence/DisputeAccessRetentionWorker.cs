using Caps.Workflow.Domain.Review;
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
                var holds = configuration
                    .GetSection("SensitiveAudit:HeldRecordIds")
                    .GetChildren()
                    .Select(value => Guid.Parse(value.Value ?? ""))
                    .ToArray();
                await using var scope = scopes.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
                var deleted = await PurgeAsync(db, clock.GetUtcNow(), holds, stoppingToken);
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

    public static Task<int> PurgeAsync(
        WorkflowDbContext db,
        DateTimeOffset now,
        Guid[] heldCaseIds,
        CancellationToken ct
    )
    {
        var cutoff = now.AddMonths(-12);
        var events = db.Set<DisputeFileEvent>();
        var batch = events
            .Where(entry =>
                entry.At < cutoff
                && FileAccessActions.Contains(entry.Action)
                && db.ReviewDisputes.Any(dispute =>
                    dispute.Id == entry.DisputeId
                    && (
                        dispute.Status == ReviewDispute.Resolved
                        || dispute.Status == ReviewDispute.Withdrawn
                    )
                    && !heldCaseIds.Contains(dispute.ReviewCaseId)
                )
                && !db.EventOutbox.Any(queued => queued.Id == entry.Id && queued.SentAt == null)
            )
            .OrderBy(entry => entry.At)
            .ThenBy(entry => entry.Id)
            .Take(1000)
            .Select(entry => entry.Id);
        return events.Where(entry => batch.Contains(entry.Id)).ExecuteDeleteAsync(ct);
    }
}
