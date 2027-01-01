using Caps.Workflow.Application.Features.Documents;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>
/// FIX-06 01/05 transition: drafts and chats older than this date get the full window from it, and nothing
/// expires before it. The date comes from Fix06:RetentionStartsAt and is recorded the first time it is used
/// after it passes, so a later configuration change can never shorten or restart the transition.
/// </summary>
public sealed record RetentionStart(DateTimeOffset? ConfiguredAt)
{
    public DateTimeOffset? PublishedAt { get; private init; }
    public bool Automatic { get; private init; }
    public bool Demo { get; private init; }
    public int NoticeDays { get; private init; }

    public static RetentionStart ForSharedLocal(DateTimeOffset start) =>
        new(start.ToUniversalTime()) { Automatic = true };

    /// <summary>Only called after the development database and storage guards have passed.</summary>
    public static RetentionStart ForFixture(IConfiguration config)
    {
        var demo = config.GetValue<bool>("Fix06:UseDemoSchedule");
        var published = config.GetValue<DateTimeOffset?>("Fix06:PublishedAt");
        var start = config.GetValue<DateTimeOffset?>("Fix06:RetentionStartsAt");
        if (demo)
        {
            if (published.HasValue || start.HasValue)
            {
                throw new InvalidOperationException(
                    "Choose either the FIX-06 demo or explicit local dates."
                );
            }
            published = new DateTimeOffset(2026, 12, 1, 0, 0, 0, TimeSpan.FromHours(7));
            start = new DateTimeOffset(2027, 1, 1, 0, 0, 0, TimeSpan.FromHours(7));
        }
        var days = demo || config.GetValue<bool>("Fix06:IncludesFeeChange") ? 20 : 7;
        if (
            published.HasValue
            && start.HasValue
            && start.Value - published.Value < TimeSpan.FromDays(days)
        )
        {
            throw new InvalidOperationException($"FIX-06 requires at least {days} days of notice.");
        }
        return new RetentionStart(start?.ToUniversalTime())
        {
            PublishedAt = published?.ToUniversalTime(),
            Automatic = config.GetValue<bool>("Fix06:RunMaintenance"),
            Demo = demo,
            NoticeDays = days,
        };
    }

    /// <summary>Read-only operator view. A recorded start remains authoritative after configuration changes.</summary>
    public async Task<object> ScheduleAsync(
        WorkflowDbContext db,
        DateTimeOffset now,
        CancellationToken ct
    )
    {
        var recorded = await ReadAsync(db, ct);
        var effective = recorded ?? ConfiguredAt;
        return new
        {
            Demo,
            PublishedAt,
            ConfiguredAt,
            RecordedAt = recorded,
            EffectiveAt = effective,
            TransitionUntil = effective?.AddDays(RetentionTransition.Days),
            Automatic,
            NoticeDays,
            Active = effective <= now,
            Mismatch = recorded.HasValue && recorded != ConfiguredAt,
        };
    }

    private static readonly Guid Resource = new("f1060105-0000-4000-8000-000000000001");

    /// <summary>The recorded start, else the configured one; null while none is set.</summary>
    public async Task<DateTimeOffset?> ResolveAsync(
        WorkflowDbContext db,
        DateTimeOffset now,
        CancellationToken ct
    )
    {
        var recorded = await ReadAsync(db, ct);
        if (recorded is null && ConfiguredAt <= now)
        {
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"""
                INSERT INTO workspace.privacy_event_local(resource_id,kind,owner_id,occurred_at,deadline)
                VALUES ({Resource},'retention-start',NULL,{now},{ConfiguredAt})
                ON CONFLICT(resource_id,kind) DO NOTHING
                """,
                ct
            );
            recorded = await ReadAsync(db, ct);
        }
        if (recorded is null)
            return ConfiguredAt;
        // Keep the recorded date and leave a trace for the admin when the configuration moved
        if (recorded != ConfiguredAt)
        {
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"""
                INSERT INTO workspace.privacy_event_local(resource_id,kind,owner_id,occurred_at,deadline)
                VALUES ({Resource},'retention-start-mismatch',NULL,{now},{ConfiguredAt})
                ON CONFLICT(resource_id,kind) DO UPDATE SET deadline=excluded.deadline,
                occurred_at=excluded.occurred_at
                WHERE workspace.privacy_event_local.deadline IS DISTINCT FROM excluded.deadline
                """,
                ct
            );
        }
        return recorded;
    }

    // A read-only preview must not activate the policy or change the journal.
    public async Task<DateTimeOffset?> PeekAsync(WorkflowDbContext db, CancellationToken ct) =>
        await ReadAsync(db, ct) ?? ConfiguredAt;

    private static Task<DateTimeOffset?> ReadAsync(WorkflowDbContext db, CancellationToken ct) =>
        db
            .Database.SqlQuery<DateTimeOffset?>(
                $"""
                SELECT deadline AS "Value" FROM workspace.privacy_event_local
                WHERE resource_id={Resource} AND kind='retention-start'
                """
            )
            .SingleOrDefaultAsync(ct);
}
