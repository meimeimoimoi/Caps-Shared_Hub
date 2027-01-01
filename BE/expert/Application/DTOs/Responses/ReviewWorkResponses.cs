namespace Caps.Expert.Application.DTOs.Responses;

/// <summary>Rounds of "more information needed" asked for so far and the policy limit (M4).</summary>
/// <param name="CanRequestMore">False on the last allowed round: the reviewer must pass or fail.</param>
/// <param name="SupplementDueAt">
/// Gate 1 only, while the applicant is asked for more: the deadline, after which the reviewer may conclude.
/// </param>
public sealed record InformationRoundsResponse(
    int Used,
    int Max,
    bool CanRequestMore,
    DateTimeOffset? SupplementDueAt = null
);

/// <summary>What the expert sent for one competency: a short description and the files tied to it (E3, E4).</summary>
public sealed record CompetencySubmissionResponse(
    string Code,
    string? Description,
    string[] EvidenceIds
);
