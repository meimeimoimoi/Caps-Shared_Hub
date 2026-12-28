using Caps.Expert.Application.Abstractions;
using Caps.Expert.Domain.Profiles;
using Microsoft.EntityFrameworkCore;

namespace Caps.Expert.Infrastructure.Persistence;

/// <summary>
/// Inserts with ON CONFLICT so a redelivered event counts once, and inside the caller's transaction. A case
/// has one row for the delivery and one for the complaint: a graver violation in the same row (fix ignored, then the
/// complaint upheld) replaces the lighter one, with the excuse asked or granted for it.
/// </summary>
public sealed class ExpertViolations(ExpertDbContext db) : IExpertViolations
{
    public async Task<bool> AddAsync(ExpertViolation violation, CancellationToken ct) =>
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"""
            INSERT INTO expert.expert_violation (review_case_id, is_complaint, expert_profile_id, kind, points, occurred_at, excuse_files)
            VALUES ({violation.ReviewCaseId}, {violation.IsComplaint}, {violation.ExpertProfileId}, {violation.Kind}, {violation.Points}, {violation.OccurredAt}, '[]')
            ON CONFLICT (review_case_id, is_complaint) DO UPDATE
            SET kind = EXCLUDED.kind, points = EXCLUDED.points, occurred_at = EXCLUDED.occurred_at,
                excused_at = NULL, excused_by = NULL, excused_reason = NULL,
                excuse_request = NULL, excuse_requested_at = NULL, excuse_declined_at = NULL, excuse_files = '[]'
            WHERE expert_violation.points < EXCLUDED.points
            """,
            ct
        ) == 1;

    public async Task<IReadOnlyDictionary<Guid, int>> PointsAsync(
        IReadOnlyCollection<Guid>? profileIds,
        DateTimeOffset since,
        CancellationToken ct,
        DateTimeOffset? until = null
    ) =>
        await db
            .ExpertViolations.Where(x =>
                (profileIds == null || profileIds.Contains(x.ExpertProfileId))
                && x.ExcusedAt == null
                && x.OccurredAt > since
                && (until == null || x.OccurredAt <= until)
            )
            .GroupBy(x => x.ExpertProfileId)
            .Select(g => new { g.Key, Points = g.Sum(x => (int)x.Points) })
            .ToDictionaryAsync(x => x.Key, x => x.Points, ct);

    public async Task<IReadOnlyList<ExpertViolation>> ListAsync(
        Guid profileId,
        CancellationToken ct
    ) =>
        await db
            .ExpertViolations.AsNoTracking()
            .Where(x => x.ExpertProfileId == profileId)
            .OrderByDescending(x => x.OccurredAt)
            .ToListAsync(ct);

    public Task<ExpertViolation?> FindAsync(
        Guid profileId,
        Guid reviewCaseId,
        string kind,
        CancellationToken ct
    ) =>
        db.ExpertViolations.SingleOrDefaultAsync(
            x => x.ReviewCaseId == reviewCaseId && x.Kind == kind && x.ExpertProfileId == profileId,
            ct
        );

    public Task<int> CountExcusedAsync(
        Guid profileId,
        DateTimeOffset since,
        CancellationToken ct
    ) =>
        db.ExpertViolations.CountAsync(
            x => x.ExpertProfileId == profileId && x.ExcusedAt > since,
            ct
        );

    public async Task<
        IReadOnlyList<(ExpertViolation Violation, ExpertProfile Expert)>
    > ListPendingRequestsAsync(CancellationToken ct)
    {
        var rows = await db
            .ExpertViolations.AsNoTracking()
            .Where(v =>
                v.ExcuseRequestedAt != null && v.ExcuseDeclinedAt == null && v.ExcusedAt == null
            )
            .Join(db.ExpertProfiles, v => v.ExpertProfileId, p => p.Id, (v, p) => new { v, p })
            .OrderBy(x => x.v.ExcuseRequestedAt)
            .ToListAsync(ct);
        return rows.ConvertAll(x => (x.v, x.p));
    }
}
