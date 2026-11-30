using Caps.Common.Application;
using Caps.Ingestion.Constants;
using Caps.Ingestion.Data;
using Caps.Ingestion.DTOs.Responses;
using Microsoft.EntityFrameworkCore;

namespace Caps.Ingestion.Features.CrawlJobs;

/// <summary>The cronjob service asks for this week's scheduled crawl.</summary>
public sealed record TriggerScheduledCrawlCommand(IReadOnlyList<string> Sources, int? TopN);

/// <summary>
/// Starts the week's scheduled crawl unless it already ran or is running, so the cronjob can call as often
/// as it likes (after a restart, or from two instances). A FAILED run is tried again, at most
/// <see cref="MaxAttemptsPerWeek"/> times a week, so a broken crawler does not start a run every hour.
/// </summary>
public sealed class TriggerScheduledCrawlHandler(
    IngestionDbContext db,
    ICommandHandler<TriggerCrawlCommand, CrawlJobResponse> trigger,
    TimeProvider clock
) : ICommandHandler<TriggerScheduledCrawlCommand, CrawlJobResponse?>
{
    public const int MaxAttemptsPerWeek = 3;

    // Weeks follow Vietnam time (UTC+7, no daylight saving), the admins' calendar, and start on Monday.
    private static readonly TimeSpan VietnamOffset = TimeSpan.FromHours(7);

    public async Task<CrawlJobResponse?> HandleAsync(
        TriggerScheduledCrawlCommand command,
        CancellationToken ct
    )
    {
        var now = clock.GetUtcNow();
        var weekStart = WeekStart(now);
        var runs = await db
            .CrawlJobs.Where(x =>
                x.TriggerType == CrawlTriggerTypes.Scheduled && x.StartedAt >= weekStart
            )
            .Select(x => new ScheduledRun(x.Status, x.StartedAt))
            .ToListAsync(ct);
        if (!ShouldStart(runs, now))
            return null;
        // Two callers passing this check at once still start one job: TriggerCrawl lets one run at a time.
        return await trigger.HandleAsync(new(null, command.Sources, command.TopN, false), ct);
    }

    /// <summary>Monday 00:00 of the week containing <paramref name="now"/>, in Vietnam time.</summary>
    public static DateTimeOffset WeekStart(DateTimeOffset now)
    {
        var local = now.ToOffset(VietnamOffset);
        // DayOfWeek counts from Sunday = 0, so Monday is 0 days back and Sunday 6
        var monday = local.Date.AddDays(-(((int)local.DayOfWeek + 6) % 7));
        // Npgsql only accepts UTC offsets for timestamptz parameters
        return new DateTimeOffset(monday, VietnamOffset).ToUniversalTime();
    }

    /// <summary>
    /// True while every scheduled run this week failed (or was lost: still RUNNING after
    /// <see cref="TriggerCrawlHandler.LostAfter"/>, which TriggerCrawl then marks FAILED) and attempts are left.
    /// </summary>
    public static bool ShouldStart(
        IReadOnlyCollection<ScheduledRun> weekRuns,
        DateTimeOffset now
    ) =>
        weekRuns.Count < MaxAttemptsPerWeek
        && weekRuns.All(r =>
            r.Status == CrawlJobStatuses.Failed
            || (
                r.Status == CrawlJobStatuses.Running
                && r.StartedAt <= now - TriggerCrawlHandler.LostAfter
            )
        );
}

/// <summary>A scheduled crawl run started this week.</summary>
public sealed record ScheduledRun(string Status, DateTimeOffset StartedAt);
