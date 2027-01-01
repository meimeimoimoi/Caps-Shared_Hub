using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain.Applications;
using Caps.Expert.Domain.Qualifications;
using Caps.Expert.Domain.Reviews;
using Microsoft.EntityFrameworkCore;

namespace Caps.Expert.Infrastructure.Persistence;

/// <summary>EF Core queries for the review queues: filter, count and order in PostgreSQL.</summary>
public sealed class ReviewQueueReader(ExpertDbContext db, IScreeningRepository screeningRepo)
    : IReviewQueueReader
{
    // Both gates wait for the expert in this status; the claim does not expire meanwhile
    private const string WaitingForExpert = ExpertApplicationStatus.NeedMoreInformation;

    public Task<int> CountApplicationsAsync(
        IReadOnlyCollection<string> statuses,
        string? search,
        ReviewQueueScope scope,
        CancellationToken ct
    ) => Applications(statuses, search, scope).CountAsync(ct);

    public async Task<IReadOnlyList<ReviewQueueRowResponse>> ListApplicationsAsync(
        IReadOnlyCollection<string> statuses,
        string? search,
        ReviewQueueScope scope,
        int take,
        CancellationToken ct
    )
    {
        var expiredBefore = scope.ExpiredBefore;
        var source = Applications(statuses, search, scope);
        var ordered = scope.SortBy switch
        {
            "status" => scope.SortDescending
                ? source.OrderByDescending(x => x.Status)
                : source.OrderBy(x => x.Status),
            "claim" => scope.SortDescending
                ? source.OrderByDescending(x =>
                    x.ClaimedByUserId == null || (x.Status != WaitingForExpert && x.ClaimedAt <= expiredBefore)
                        ? 0 : x.ClaimedByUserId == scope.ViewerUserId ? 2 : 1)
                : source.OrderBy(x =>
                    x.ClaimedByUserId == null || (x.Status != WaitingForExpert && x.ClaimedAt <= expiredBefore)
                        ? 0 : x.ClaimedByUserId == scope.ViewerUserId ? 2 : 1),
            "holder" => scope.SortDescending
                ? source.OrderByDescending(x => x.Status == WaitingForExpert || x.ClaimedAt > expiredBefore
                    ? db.KnownReviewers.Where(r => r.UserId == x.ClaimedByUserId).Select(r => r.Email).FirstOrDefault() ?? ""
                    : "")
                : source.OrderBy(x => x.Status == WaitingForExpert || x.ClaimedAt > expiredBefore
                    ? db.KnownReviewers.Where(r => r.UserId == x.ClaimedByUserId).Select(r => r.Email).FirstOrDefault() ?? ""
                    : ""),
            "name" => scope.SortDescending
                ? source.OrderByDescending(x =>
                    EF.Functions.Collate(x.ExpertProfile.DisplayName ?? "", "C")
                )
                : source.OrderBy(x => EF.Functions.Collate(x.ExpertProfile.DisplayName ?? "", "C")),
            "years" => scope.SortDescending
                ? source.OrderByDescending(x => x.ExpertProfile.YearsExperience ?? 0)
                : source.OrderBy(x => x.ExpertProfile.YearsExperience ?? 0),
            _ => scope.SortDescending
                ? source.OrderByDescending(x => x.SubmittedAt ?? DateTimeOffset.MinValue)
                : source.OrderBy(x => x.SubmittedAt ?? DateTimeOffset.MinValue),
        };
        var rows = await ordered
            .ThenBy(x => x.Id)
            .Take(take)
            .Select(x => new QueueRow(
                new ReviewQueueRowResponse(
                    x.Id.ToString(),
                    "GATE_1",
                    x.ExpertProfile.UserId.ToString(),
                    x.ExpertProfile.DisplayName,
                    x.ExpertProfile.YearsExperience,
                    x.ExpertProfile.Fields,
                    null,
                    null,
                    x.Status,
                    x.SubmittedAt,
                    x.PreviousApplicationId != null,
                    null,
                    null,
                    null,
                    false,
                    null,
                    null,
                    false,
                    0,
                    null,
                    false
                ),
                x.ClaimedByUserId != null
                && (x.Status == WaitingForExpert || x.ClaimedAt > expiredBefore)
                    ? x.ClaimedByUserId
                    : null,
                x.ClaimedAt,
                x.Status == WaitingForExpert,
                (
                    from r in db.KnownReviewers
                    where r.UserId == x.ClaimedByUserId
                    select r.Email
                ).FirstOrDefault()
            ))
            .ToListAsync(ct);
        var summaries = await screeningRepo.GetLatestSummaryByApplicationAsync(
            rows.Select(x => Guid.Parse(x.Row.Id)).ToArray(),
            ct
        );
        return rows.ConvertAll(x =>
        {
            var response = x.ToResponse(scope);
            return summaries.TryGetValue(Guid.Parse(response.Id), out var summary)
                ? response with
                {
                    OpenScreeningPoints = summary.OpenPointCount,
                    ScreeningStatus = summary.Status,
                }
                : response;
        });
    }

    public Task<int> CountQualificationsAsync(
        IReadOnlyCollection<string> statuses,
        string? search,
        IReadOnlyCollection<string> matchingServiceCodes,
        ReviewQueueScope scope,
        CancellationToken ct
    ) => Qualifications(statuses, search, matchingServiceCodes, scope).CountAsync(ct);

    public async Task<IReadOnlyList<ReviewQueueRowResponse>> ListQualificationsAsync(
        IReadOnlyCollection<string> statuses,
        string? search,
        IReadOnlyCollection<string> matchingServiceCodes,
        ReviewQueueScope scope,
        int take,
        CancellationToken ct
    )
    {
        var expiredBefore = scope.ExpiredBefore;
        // Final approval waits from the Gate 2 PASS, so the oldest pass (the overdue ones) comes first
        var source = Qualifications(statuses, search, matchingServiceCodes, scope);
        var ordered = scope.SortBy switch
        {
            "status" => scope.SortDescending
                ? source.OrderByDescending(x => x.Status)
                : source.OrderBy(x => x.Status),
            "claim" => scope.SortDescending
                ? source.OrderByDescending(x =>
                    x.ClaimedByUserId == null || (x.Status != WaitingForExpert && x.ClaimedAt <= expiredBefore)
                        ? 0 : x.ClaimedByUserId == scope.ViewerUserId ? 2 : 1)
                : source.OrderBy(x =>
                    x.ClaimedByUserId == null || (x.Status != WaitingForExpert && x.ClaimedAt <= expiredBefore)
                        ? 0 : x.ClaimedByUserId == scope.ViewerUserId ? 2 : 1),
            "holder" => scope.SortDescending
                ? source.OrderByDescending(x => x.Status == WaitingForExpert || x.ClaimedAt > expiredBefore
                    ? db.KnownReviewers.Where(r => r.UserId == x.ClaimedByUserId).Select(r => r.Email).FirstOrDefault() ?? ""
                    : "")
                : source.OrderBy(x => x.Status == WaitingForExpert || x.ClaimedAt > expiredBefore
                    ? db.KnownReviewers.Where(r => r.UserId == x.ClaimedByUserId).Select(r => r.Email).FirstOrDefault() ?? ""
                    : ""),
            "name" => scope.SortDescending
                ? source.OrderByDescending(x =>
                    EF.Functions.Collate(x.ExpertProfile.DisplayName ?? "", "C")
                )
                : source.OrderBy(x => EF.Functions.Collate(x.ExpertProfile.DisplayName ?? "", "C")),
            "years" => scope.SortDescending
                ? source.OrderByDescending(x => x.ExpertProfile.YearsExperience ?? 0)
                : source.OrderBy(x => x.ExpertProfile.YearsExperience ?? 0),
            _ => scope.SortDescending
                ? source.OrderByDescending(x =>
                    (
                        scope.SortBy == "submittedAt" ? (DateTimeOffset?)x.SubmittedAt
                        : x.Status == QualificationStatus.PendingFinalApproval ? x.DecidedAt
                        : (DateTimeOffset?)x.SubmittedAt
                    ) ?? DateTimeOffset.MinValue
                )
                : source.OrderBy(x =>
                    (
                        scope.SortBy == "submittedAt" ? (DateTimeOffset?)x.SubmittedAt
                        : x.Status == QualificationStatus.PendingFinalApproval ? x.DecidedAt
                        : (DateTimeOffset?)x.SubmittedAt
                    ) ?? DateTimeOffset.MinValue
                ),
        };
        var rows = await ordered
            .ThenBy(x => x.Id)
            .Take(take)
            .Select(x => new QueueRow(
                new ReviewQueueRowResponse(
                    x.Id.ToString(),
                    "GATE_2",
                    x.ExpertProfile.UserId.ToString(),
                    x.ExpertProfile.DisplayName,
                    x.ExpertProfile.YearsExperience,
                    x.ExpertProfile.Fields,
                    x.ServiceCode,
                    null,
                    x.Status,
                    x.SubmittedAt,
                    x.PreviousQualificationId != null,
                    null,
                    null,
                    null,
                    false,
                    x.Status == QualificationStatus.PendingFinalApproval ? x.DecidedAt : null,
                    null,
                    false,
                    0,
                    null,
                    false
                ),
                x.ClaimedByUserId != null
                && (x.Status == WaitingForExpert || x.ClaimedAt > expiredBefore)
                    ? x.ClaimedByUserId
                    : null,
                x.ClaimedAt,
                x.Status == WaitingForExpert,
                (
                    from r in db.KnownReviewers
                    where r.UserId == x.ClaimedByUserId
                    select r.Email
                ).FirstOrDefault()
            ))
            .ToListAsync(ct);
        var summaries = await screeningRepo.GetLatestSummaryByApplicationAsync(
            rows.Select(x => Guid.Parse(x.Row.Id)).ToArray(),
            ct
        );
        return rows.ConvertAll(x =>
        {
            var response = x.ToResponse(scope);
            return summaries.TryGetValue(Guid.Parse(response.Id), out var summary)
                ? response with
                {
                    OpenScreeningPoints = summary.OpenPointCount,
                    ScreeningStatus = summary.Status,
                }
                : response;
        });
    }

    public Task<int> CountFinalApprovalsPassedBeforeAsync(
        DateTimeOffset passedBefore,
        CancellationToken ct
    ) =>
        db
            .Qualifications.AsNoTracking()
            .CountAsync(
                x =>
                    x.Status == QualificationStatus.PendingFinalApproval
                    && x.DecidedAt < passedBefore,
                ct
            );

    public async Task<IReadOnlyDictionary<string, int>> CountApplicationsByStatusAsync(
        CancellationToken ct
    ) =>
        await db
            .ExpertApplications.AsNoTracking()
            .Where(x => x.Status != ExpertApplicationStatus.Draft)
            .GroupBy(x => x.Status)
            .Select(g => new { Status = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.Status, x => x.Count, ct);

    public async Task<IReadOnlyDictionary<string, int>> CountQualificationsByStatusAsync(
        CancellationToken ct
    ) =>
        await db
            .Qualifications.AsNoTracking()
            .GroupBy(x => x.Status)
            .Select(g => new { Status = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.Status, x => x.Count, ct);

    public async Task<IReadOnlyDictionary<string, int>> CountApplicationsByStatusAsync(
        ReviewQueueScope scope,
        CancellationToken ct
    ) =>
        await ByClaim(
                db.ExpertApplications.AsNoTracking()
                    .Where(x => x.Status != ExpertApplicationStatus.Draft),
                scope
            )
            .GroupBy(x => x.Status)
            .Select(g => new { Status = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.Status, x => x.Count, ct);

    public async Task<IReadOnlyDictionary<string, int>> CountQualificationsByStatusAsync(
        ReviewQueueScope scope,
        CancellationToken ct
    ) =>
        await ByClaim(db.Qualifications.AsNoTracking(), scope)
            .GroupBy(x => x.Status)
            .Select(g => new { Status = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.Status, x => x.Count, ct);

    private IQueryable<ExpertApplication> Applications(
        IReadOnlyCollection<string> statuses,
        string? search,
        ReviewQueueScope scope
    )
    {
        var query = ByClaim(
            db.ExpertApplications.AsNoTracking().Where(x => statuses.Contains(x.Status)),
            scope
        );
        if (search == null)
            return query;
        var pattern = Like(search);
        if (scope.ReviewerPreview)
        {
            var referencePrefix = pattern[1..];
            return query.Where(x => EF.Functions.ILike(x.Id.ToString(), referencePrefix));
        }
        return query.Where(x =>
            EF.Functions.ILike(x.ExpertProfile.DisplayName ?? "", pattern)
            || EF.Functions.ILike(x.ExpertProfile.ContactEmail ?? "", pattern)
        );
    }

    private IQueryable<ExpertServiceQualification> Qualifications(
        IReadOnlyCollection<string> statuses,
        string? search,
        IReadOnlyCollection<string> matchingServiceCodes,
        ReviewQueueScope scope
    )
    {
        var query = ByClaim(
            db.Qualifications.AsNoTracking().Where(x => statuses.Contains(x.Status)),
            scope
        );
        if (search == null)
            return query;
        var pattern = Like(search);
        if (scope.ReviewerPreview)
        {
            var referencePrefix = pattern[1..];
            return query.Where(x =>
                EF.Functions.ILike(x.Id.ToString(), referencePrefix)
                || matchingServiceCodes.Contains(x.ServiceCode)
            );
        }
        return query.Where(x =>
            EF.Functions.ILike(x.ExpertProfile.DisplayName ?? "", pattern)
            || EF.Functions.ILike(x.ExpertProfile.ContactEmail ?? "", pattern)
            || matchingServiceCodes.Contains(x.ServiceCode)
        );
    }

    // A claim is active while waiting for the expert or until the hold runs out (same rule as ReviewClaimRules)
    private static IQueryable<ExpertApplication> ByClaim(
        IQueryable<ExpertApplication> query,
        ReviewQueueScope scope
    )
    {
        var viewer = scope.ViewerUserId;
        var expiredBefore = scope.ExpiredBefore;
        return scope.ClaimFilter switch
        {
            ReviewClaimFilter.Mine => query.Where(x =>
                x.ClaimedByUserId == viewer
                && (x.Status == WaitingForExpert || x.ClaimedAt > expiredBefore)
            ),
            ReviewClaimFilter.Unclaimed => query.Where(x =>
                x.ClaimedByUserId == null
                || (x.Status != WaitingForExpert && x.ClaimedAt <= expiredBefore)
            ),
            ReviewClaimFilter.MineOrUnclaimed => query.Where(x =>
                x.ClaimedByUserId == null
                || x.ClaimedByUserId == viewer
                || (x.Status != WaitingForExpert && x.ClaimedAt <= expiredBefore)
            ),
            _ => query,
        };
    }

    private static IQueryable<ExpertServiceQualification> ByClaim(
        IQueryable<ExpertServiceQualification> query,
        ReviewQueueScope scope
    )
    {
        var viewer = scope.ViewerUserId;
        var expiredBefore = scope.ExpiredBefore;
        return scope.ClaimFilter switch
        {
            ReviewClaimFilter.Mine => query.Where(x =>
                x.ClaimedByUserId == viewer
                && (x.Status == WaitingForExpert || x.ClaimedAt > expiredBefore)
            ),
            ReviewClaimFilter.Unclaimed => query.Where(x =>
                x.ClaimedByUserId == null
                || (x.Status != WaitingForExpert && x.ClaimedAt <= expiredBefore)
            ),
            ReviewClaimFilter.MineOrUnclaimed => query.Where(x =>
                x.ClaimedByUserId == null
                || x.ClaimedByUserId == viewer
                || (x.Status != WaitingForExpert && x.ClaimedAt <= expiredBefore)
            ),
            _ => query,
        };
    }

    // ILIKE treats % and _ as wildcards and \ as the escape character: search for them literally
    private static string Like(string search) =>
        "%" + search.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";

    /// <summary>A queue row with its raw claim; the expiry and "mine" are worked out after reading.</summary>
    private sealed record QueueRow(
        ReviewQueueRowResponse Row,
        Guid? HolderUserId,
        DateTimeOffset? ClaimedAt,
        bool WaitingForExpert,
        string? HolderEmail
    )
    {
        public ReviewQueueRowResponse ToResponse(ReviewQueueScope scope)
        {
            var row = scope.ReviewerPreview
                ? Row with
                {
                    ApplicantUserId = "",
                    DisplayName = null,
                }
                : Row;
            if (HolderUserId == null)
            {
                return row;
            }
            return row with
            {
                ClaimedByUserId = scope.ReviewerPreview ? null : HolderUserId.ToString(),
                ClaimedByEmail = scope.ReviewerPreview ? null : HolderEmail,
                ClaimExpiresAt = ReviewClaimRules.ExpiresAt(
                    HolderUserId,
                    ClaimedAt,
                    WaitingForExpert,
                    scope.Hold
                ),
                HeldByMe = HolderUserId == scope.ViewerUserId,
                IsHeld = true,
            };
        }
    }
}
