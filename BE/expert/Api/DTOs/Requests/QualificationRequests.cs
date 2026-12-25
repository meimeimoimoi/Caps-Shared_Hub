using System.ComponentModel.DataAnnotations;
using Caps.Expert.Application.Common;
using Caps.Expert.Application.Features.Approvals;
using Caps.Expert.Application.Features.Fields;
using Caps.Expert.Application.Features.Qualifications;
using Caps.Expert.Application.Features.Reviews;
using Caps.Expert.Application.Features.Violations;
using Caps.Expert.Domain.Qualifications;

namespace Caps.Expert.Api.DTOs.Requests;

/// <summary>Registers for one catalog service, e.g. HUMAN_VERIFICATION.</summary>
public sealed record RegisterForServiceRequest([Required, MaxLength(64)] string ServiceCode)
{
    public RegisterForServiceCommand ToCommand(Applicant applicant) => new(applicant, ServiceCode);
}

/// <summary>Sends the qualification back to competency review, with an optional note.</summary>
public sealed record SupplementQualificationRequest([MaxLength(2000)] string? Note);

/// <summary>A public link as competency evidence and the competencies (C1…C5) it supports.</summary>
public sealed record AddQualificationEvidenceLinkRequest(
    [MaxLength(2048)] string? SourceUrl,
    [MaxLength(5)] string[]? Competencies
);

/// <summary>The competencies (C1…C5) one competency file supports; at least one.</summary>
public sealed record EvidenceCompetenciesRequest([MaxLength(5)] string[]? Competencies);

/// <summary>The expert's short explanation for one competency; empty clears it.</summary>
public sealed record CompetencyDescriptionRequest(
    [MaxLength(CompetencyEvidenceRules.MaxDescriptionLength)] string? Text
);

/// <summary>
/// Gate 2 decision: one result per competency C1…C5. The outcome is derived from them
/// (any FAIL → FAIL, else any NEED_MORE_INFORMATION → NEED_MORE_INFORMATION, else PENDING_FINAL_APPROVAL).
/// </summary>
public sealed record CompetencyDecisionRequest(
    [Required, MaxLength(5)] CompetencyResultRequest[] Competencies,
    [MaxLength(2000)] string? Note
)
{
    public DecideCompetencyCommand ToCommand(Guid reviewerUserId, Guid qualificationId) =>
        new(reviewerUserId, qualificationId, CompetencyResultRequest.ToResults(Competencies), Note);
}

/// <summary>Decision on a field request: one result for each of C1 and C4.</summary>
/// <param name="SubmittedAt">submittedAt of the request as the reviewer read it, so a newer supplement is never missed.</param>
public sealed record FieldChangeDecisionRequest(
    [Required, MaxLength(5)] CompetencyResultRequest[] Competencies,
    DateTimeOffset SubmittedAt
)
{
    public DecideFieldChangeCommand ToCommand(Guid reviewerUserId, Guid requestId) =>
        new(
            reviewerUserId,
            requestId,
            CompetencyResultRequest.ToResults(Competencies),
            SubmittedAt
        );
}

/// <summary>Result of one competency with its note and the files it relies on.</summary>
/// <param name="Note">Required for every result (COMPETENCY_NOTE_REQUIRED otherwise).</param>
/// <param name="EvidenceIds">Required for PASS and FAIL; may be empty for NEED_MORE_INFORMATION.</param>
public sealed record CompetencyResultRequest(
    [Required, MaxLength(8)] string Code,
    [Required, MaxLength(32)] string Result,
    [MaxLength(2000)] string? Note,
    [MaxLength(50)] Guid[]? EvidenceIds
)
{
    /// <summary>A null entry is dropped, so the missing criterion is reported instead of crashing.</summary>
    public static CompetencyResult[] ToResults(IEnumerable<CompetencyResultRequest?> items) =>
        items
            .OfType<CompetencyResultRequest>()
            .Select(x => new CompetencyResult(x.Code, x.Result, x.Note, x.EvidenceIds ?? []))
            .ToArray();
}

/// <summary>Final approval: APPROVE or RETURN_FOR_REVIEW; the note is required to return for review.</summary>
public sealed record FinalApprovalRequest(
    [Required, MaxLength(32)] string Decision,
    [MaxLength(2000)] string? Note
)
{
    public DecideFinalApprovalCommand ToCommand(Guid approverUserId, Guid qualificationId) =>
        new(approverUserId, qualificationId, Decision, Note);
}

/// <summary>SUSPEND (note required) or REINSTATE an approved service.</summary>
public sealed record ServiceAccessRequest(
    [Required, MaxLength(32)] string Action,
    [MaxLength(2000)] string? Note
)
{
    public ChangeServiceAccessCommand ToCommand(Guid adminUserId, Guid qualificationId) =>
        new(adminUserId, qualificationId, Action, Note);
}

/// <summary>Why the admin takes the field back; the expert reads it, the client does not.</summary>
public sealed record RevokeFieldRequest([Required, MaxLength(1000)] string Reason)
{
    public RevokeFieldCommand ToCommand(Guid adminUserId, Guid profileId, string field) =>
        new(adminUserId, profileId, field, Reason);
}

/// <summary>Why the violation is excused (force majeure).</summary>
public sealed record ExcuseViolationRequest([Required, MaxLength(1000)] string Reason)
{
    public ExcuseViolationCommand ToCommand(
        Guid adminUserId,
        Guid profileId,
        Guid reviewCaseId,
        string kind
    ) => new(adminUserId, profileId, reviewCaseId, kind, Reason);
}
