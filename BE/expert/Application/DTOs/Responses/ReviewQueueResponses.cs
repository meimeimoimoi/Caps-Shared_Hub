namespace Caps.Expert.Application.DTOs.Responses;

/// <summary>One row of the review queue: an eligibility application (GATE_1) or a service qualification (GATE_2).</summary>
/// <param name="Gate">GATE_1 for an eligibility application, GATE_2 for a service qualification.</param>
/// <param name="ServiceCode">Service of a qualification; null for an application.</param>
/// <param name="ServiceName">Catalog name of that service; null when unknown or for an application.</param>
/// <param name="IsReapplication">True when it follows an earlier rejection of the same kind.</param>
/// <param name="ClaimedByUserId">Reviewer holding it now; null when nobody does (or the claim expired).</param>
/// <param name="ClaimedByEmail">That reviewer's email as last seen; null when unknown.</param>
/// <param name="ClaimExpiresAt">When the claim lapses; null while waiting for the expert or when free.</param>
/// <param name="HeldByMe">True when the caller holds it.</param>
/// <param name="PassedAt">When Gate 2 passed, while the qualification waits for final approval; null otherwise.</param>
/// <param name="FinalApprovalDueAt">When the final approval is due (policy FinalApprovalDays); null otherwise.</param>
/// <param name="FinalApprovalOverdue">True once that time has passed; the row is listed first and flagged.</param>
public sealed record ReviewQueueRowResponse(
    string Id,
    string Gate,
    string ApplicantUserId,
    string? DisplayName,
    int? YearsExperience,
    string[] Fields,
    string? ServiceCode,
    string? ServiceName,
    string Status,
    DateTimeOffset? SubmittedAt,
    bool IsReapplication,
    string? ClaimedByUserId = null,
    string? ClaimedByEmail = null,
    DateTimeOffset? ClaimExpiresAt = null,
    bool HeldByMe = false,
    DateTimeOffset? PassedAt = null,
    DateTimeOffset? FinalApprovalDueAt = null,
    bool FinalApprovalOverdue = false,
    int OpenScreeningPoints = 0,
    string? ScreeningStatus = null,
    bool IsHeld = false
);

/// <summary>One page of the review queue, oldest submission first, with the number of matching rows.</summary>
/// <param name="SlaDays">Days a review may wait before it is flagged (policy ReviewSlaDays).</param>
public sealed record ReviewQueuePageResponse(
    ReviewQueueRowResponse[] Items,
    int Page,
    int PageSize,
    int Total,
    int SlaDays
);

/// <summary>Limited queue data for reviewers, including records they currently hold.</summary>
public sealed record ReviewerQueueRowResponse(
    string Id,
    string Gate,
    string? ServiceCode,
    string? ServiceName,
    string Status,
    DateTimeOffset? SubmittedAt,
    bool IsReapplication,
    DateTimeOffset? ClaimExpiresAt,
    bool HeldByMe,
    bool IsHeld,
    int OpenScreeningPoints,
    string? ScreeningStatus
)
{
    public static ReviewerQueueRowResponse From(ReviewQueueRowResponse row) =>
        new(
            row.Id,
            row.Gate,
            row.ServiceCode,
            row.ServiceName,
            row.Status,
            row.SubmittedAt,
            row.IsReapplication,
            row.ClaimExpiresAt,
            row.HeldByMe,
            row.IsHeld,
            row.OpenScreeningPoints,
            row.ScreeningStatus
        );
}

/// <summary>A page of the limited reviewer queue.</summary>
public sealed record ReviewerQueuePageResponse(
    ReviewerQueueRowResponse[] Items,
    int Page,
    int PageSize,
    int Total,
    int SlaDays
);

/// <summary>Rows per status, for tab counts and sidebar badges, without loading the rows.</summary>
/// <param name="AvailableApplications">Per status, only those held by the caller or by nobody.</param>
/// <param name="AvailableQualifications">Per status, only those held by the caller or by nobody.</param>
/// <param name="SlaDays">Days a review may wait before it is flagged (policy ReviewSlaDays).</param>
/// <param name="FinalApprovalOverdue">Qualifications waiting for final approval past their due time (D8).</param>
public sealed record ReviewQueueCountsResponse(
    IReadOnlyDictionary<string, int> Applications,
    IReadOnlyDictionary<string, int> Qualifications,
    IReadOnlyDictionary<string, int> AvailableApplications,
    IReadOnlyDictionary<string, int> AvailableQualifications,
    int SlaDays,
    int FinalApprovalOverdue
);
