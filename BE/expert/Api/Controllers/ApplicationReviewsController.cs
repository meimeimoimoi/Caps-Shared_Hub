using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Expert.Api.DTOs.Requests;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Application.Features.Identity;
using Caps.Expert.Application.Features.Reviews;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Expert.Api.Controllers;

/// <summary>
/// Gate 1 (eligibility) review of expert applications by authorized reviewers. Gate 1 is decided per
/// expert, not per service: ELIGIBLE does not list the expert on the marketplace yet.
/// </summary>
[ApiController, RequirePermission(Permission.ExpertReview)]
[Route("api/v1/admin/experts/applications")]
public sealed class ApplicationReviewsController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Lists applications in one status, oldest submission first.</summary>
    /// <param name="status">Defaults to SUBMITTED (waiting for Gate 1).</param>
    /// <response code="200">The queue (may be empty).</response>
    /// <response code="403">Missing the ExpertReview permission.</response>
    [RequireSessionCheck]
    [HttpGet]
    public async Task<IActionResult> List(
        [FromQuery] string? status,
        [FromServices]
            IQueryHandler<
            ListApplicationsForReviewQuery,
            IReadOnlyList<ReviewQueueItemResponse>
        > handler,
        CancellationToken ct
    )
    {
        var queue = await handler.HandleAsync(new(status), ct);
        var preview = queue
            .Select(row =>
                row with
                {
                    ApplicantUserId = "",
                    DisplayName = null,
                    YearsExperience = null,
                    Fields = [],
                }
            )
            .ToArray();
        return Ok(ApiResponse<IReadOnlyList<ReviewQueueItemResponse>>.Ok(preview));
    }

    /// <summary>Returns a limited preview and the caller's current claim state for Gate 1.</summary>
    /// <response code="200">The review preview.</response>
    /// <response code="404">The review does not exist.</response>
    [RequireSessionCheck]
    [HttpGet("{id:guid}/preview")]
    [ReviewAccessAudit("GATE_1", "SUMMARY")]
    public async Task<IActionResult> Preview(
        Guid id,
        [FromServices]
            IQueryHandler<GetApplicationReviewPreviewQuery, ReviewPreviewResponse> handler,
        CancellationToken ct
    )
    {
        var preview = await handler.HandleAsync(new(id, UserId), ct);
        Response.Headers.CacheControl = "private, no-store";
        return Ok(ApiResponse<ReviewPreviewResponse>.Ok(preview));
    }

    /// <summary>Returns one application with its files, history and latest Gate 1 results.</summary>
    /// <remarks>suggestedExperienceResult is the EV-06 result the declared years point to.</remarks>
    /// <response code="200">The application.</response>
    /// <response code="403">Missing the ExpertReview permission.</response>
    /// <response code="404">APPLICATION_NOT_FOUND.</response>
    [RequireSessionCheck]
    [HttpGet("{id:guid}")]
    [ReviewAccessAudit("GATE_1", "DETAIL")]
    public async Task<IActionResult> Get(
        Guid id,
        [FromServices]
            IQueryHandler<GetApplicationForReviewQuery, ReviewApplicationResponse> handler,
        CancellationToken ct
    )
    {
        var application = await handler.HandleAsync(new(id, UserId), ct);
        Response.Headers.CacheControl = "private, no-store";
        return Ok(ApiResponse<ReviewApplicationResponse>.Ok(application));
    }

    /// <summary>Downloads one file of the application.</summary>
    /// <response code="200">The file bytes.</response>
    /// <response code="403">Missing the ExpertReview permission.</response>
    /// <response code="404">EVIDENCE_NOT_FOUND (also when the file belongs to another application).</response>
    [RequireSessionCheck]
    [RequireStaffAction]
    [HttpGet("{id:guid}/evidence/{evidenceId:guid}/file")]
    [ReviewAccessAudit("GATE_1", "ORIGINAL")]
    public async Task<IActionResult> OpenEvidence(
        Guid id,
        Guid evidenceId,
        [FromServices] IQueryHandler<OpenApplicationEvidenceQuery, ExpertEvidenceFile> handler,
        CancellationToken ct
    )
    {
        var file = await handler.HandleAsync(new(id, evidenceId, UserId), ct);
        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers.CacheControl = "private, no-store";
        return new ReviewEvidenceResult(file) { FileDownloadName = file.FileName };
    }

    /// <summary>Shows one submitted EV-01 identity image of the application the caller holds.</summary>
    /// <remarks>
    /// Checked on every open: the review claim, the session and a fresh passkey proof for this exact request
    /// (503 when staff verification is off). Display only, never as a download. Each open is recorded with the
    /// reviewer, time, image version and outcome, without the image or any document number.
    /// </remarks>
    /// <response code="200">The image, inline and not cached.</response>
    /// <response code="403">STAFF_ACTION_VERIFICATION_REQUIRED, missing ExpertReview, or the caller does not hold the claim.</response>
    /// <response code="404">EVIDENCE_NOT_FOUND: unknown, erased, unsent or of another application.</response>
    /// <response code="503">Staff verification or the identity store is unavailable.</response>
    [RequireSessionCheck]
    [RequireStaffAction(RequireEnabledPolicy = true)]
    [HttpGet("{id:guid}/identity/{evidenceId:guid}")]
    [ReviewAccessAudit("GATE_1", "IDENTITY")]
    public async Task<IActionResult> OpenIdentity(
        Guid id,
        Guid evidenceId,
        [FromServices]
            IQueryHandler<OpenIdentityDocumentForReviewQuery, ExpertEvidenceFile> handler,
        CancellationToken ct
    )
    {
        var file = await handler.HandleAsync(new(id, evidenceId, UserId), ct);
        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers.CacheControl = "private, no-store";
        Response.Headers.ContentDisposition = "inline";
        return new ReviewEvidenceResult(file);
    }

    /// <summary>Takes the application from the shared queue so only the caller can decide it.</summary>
    /// <remarks>
    /// One conditional update: of two reviewers claiming at once only one wins. Claiming again while holding it
    /// changes nothing. The claim lasts ReviewClaimHours (policy, 72 by default) and is kept while more
    /// information is requested; the resubmission restarts it. A final decision frees the application.
    /// </remarks>
    /// <response code="200">The application with the caller as holder.</response>
    /// <response code="403">Missing the ExpertReview permission, or SELF_REVIEW_NOT_ALLOWED.</response>
    /// <response code="404">APPLICATION_NOT_FOUND.</response>
    /// <response code="409">REVIEW_CLAIMED (another reviewer holds it) or APPLICATION_NOT_IN_REVIEW.</response>
    [RequireSessionCheck]
    [HttpPost("{id:guid}/claim")]
    public async Task<IActionResult> Claim(
        Guid id,
        [FromServices] ICommandHandler<ClaimApplicationCommand, ReviewApplicationResponse> handler,
        CancellationToken ct
    )
    {
        var application = await handler.HandleAsync(new(UserId, currentUser.Email, id), ct);
        Response.Headers.CacheControl = "private, no-store";
        return Ok(ApiResponse<ReviewApplicationResponse>.Ok(application));
    }

    /// <summary>Gives the application back to the shared queue.</summary>
    /// <response code="204">The claim was released.</response>
    /// <response code="403">Missing the ExpertReview permission.</response>
    /// <response code="404">APPLICATION_NOT_FOUND.</response>
    /// <response code="409">REVIEW_NOT_CLAIMED: the caller does not hold it.</response>
    [RequireSessionCheck]
    [HttpPost("{id:guid}/release")]
    public async Task<IActionResult> Release(
        Guid id,
        [FromServices] ICommandHandler<ReleaseApplicationCommand> handler,
        CancellationToken ct
    )
    {
        await handler.HandleAsync(new(UserId, id), ct);
        return NoContent();
    }

    /// <summary>Records the Gate 1 decision from the results of EV-01…EV-06.</summary>
    /// <remarks>
    /// Any FAIL → NOT_ELIGIBLE (closed; a new application is allowed after the policy wait, 30 days by default).
    /// Otherwise any NEED_MORE_INFORMATION → back to the applicant, who supplements the same application.
    /// All PASS → ELIGIBLE. Every result other than PASS needs a note, shown to the applicant.
    /// NOT_APPLICABLE is allowed only on the criteria in notApplicableCriteria (EV-03 by default), needs a note,
    /// counts as PASS and is not sent to the applicant as an issue. Criteria proven by an agreed statement
    /// (declarationPassedCriteria: EV-04, EV-05) pass by default: PASS or no entry records PASS with a note
    /// saying it came from the statement; FAIL or NEED_MORE_INFORMATION with a note is kept when the reviewer
    /// has grounds against the statement. The EV-06 minimum in force is stored with the decision.
    /// ELIGIBLE while the catalog offers a single service also opens that service's competency assessment in
    /// PREPARING (skipped when the expert already has one for it). NEED_MORE_INFORMATION is refused with
    /// INFORMATION_REQUEST_LIMIT once the MaxInformationRequests rounds (policy, 2 by default) were used.
    /// </remarks>
    /// <response code="200">The application after the decision.</response>
    /// <response code="400">INVALID_ELIGIBILITY_CRITERIA, INVALID_ELIGIBILITY_RESULT, ELIGIBILITY_NOTE_REQUIRED or EXPERIENCE_BELOW_MINIMUM.</response>
    /// <response code="403">Missing the ExpertReview permission, or SELF_REVIEW_NOT_ALLOWED.</response>
    /// <response code="404">APPLICATION_NOT_FOUND.</response>
    /// <response code="409">APPLICATION_NOT_IN_REVIEW (only SUBMITTED applications can be decided) , REVIEW_NOT_CLAIMED (claim it first; it returned to the queue or belongs to another reviewer), SCREENING_POINTS_UNRESOLVED or INFORMATION_REQUEST_LIMIT.</response>
    /// <response code="503">SESSION_CHECK_UNAVAILABLE: the session could not be checked.</response>
    [HttpPost("{id:guid}/eligibility-decision"), RequireSessionCheck]
    public async Task<IActionResult> Decide(
        Guid id,
        EligibilityDecisionRequest r,
        [FromServices] ICommandHandler<DecideEligibilityCommand, ReviewApplicationResponse> handler,
        CancellationToken ct
    )
    {
        var application = await handler.HandleAsync(r.ToCommand(UserId, id), ct);
        return Ok(ApiResponse<ReviewApplicationResponse>.Ok(application));
    }

    /// <summary>Resolves or reopens one Gate 1 screening point (CHECKED with reason, USED_FOR_SUPPLEMENT, or REOPEN).</summary>
    /// <remarks>
    /// CHECKED requires a non-empty reason; USED_FOR_SUPPLEMENT records an open discrepancy so it can feed Gate 1
    /// supplemental feedback; REOPEN returns a resolved point to OPEN. Every OPEN point must be resolved before Decide succeeds.
    /// </remarks>
    /// <response code="200">The application with updated screening points.</response>
    /// <response code="400">INVALID_SCREENING_ACTION, SCREENING_REASON_REQUIRED or SCREENING_REASON_TOO_LONG.</response>
    /// <response code="403">Missing the ExpertReview permission.</response>
    /// <response code="404">APPLICATION_NOT_FOUND, SCREENING_NOT_FOUND or SCREENING_POINT_NOT_FOUND.</response>
    /// <response code="409">APPLICATION_NOT_IN_REVIEW or REVIEW_NOT_CLAIMED.</response>
    /// <response code="503">SESSION_CHECK_UNAVAILABLE: the session could not be checked.</response>
    [HttpPost("{id:guid}/screening/points/{pointId:guid}/resolve"), RequireSessionCheck]
    public async Task<IActionResult> ResolveScreeningPoint(
        Guid id,
        Guid pointId,
        ResolveScreeningPointRequest r,
        [FromServices]
            ICommandHandler<ResolveScreeningPointCommand, ReviewApplicationResponse> handler,
        CancellationToken ct
    )
    {
        var application = await handler.HandleAsync(r.ToCommand(UserId, id, pointId), ct);
        return Ok(ApiResponse<ReviewApplicationResponse>.Ok(application));
    }

    /// <summary>Retries AI screening when the latest run failed or timed out.</summary>
    /// <remarks>
    /// Starts a new FAILED/TIMEOUT follow-up run in RUNNING state and wakes the background extraction worker
    /// without re-extracting evidence files that already completed extraction.
    /// </remarks>
    /// <response code="200">The application with the new screening run.</response>
    /// <response code="403">Missing the ExpertReview permission.</response>
    /// <response code="404">APPLICATION_NOT_FOUND or SCREENING_NOT_FOUND.</response>
    /// <response code="409">APPLICATION_NOT_IN_REVIEW, REVIEW_NOT_CLAIMED or SCREENING_RUN_NOT_RETRYABLE.</response>
    /// <response code="503">SESSION_CHECK_UNAVAILABLE: the session could not be checked.</response>
    [HttpPost("{id:guid}/screening/retry"), RequireSessionCheck]
    public async Task<IActionResult> RetryScreening(
        Guid id,
        [FromServices] ICommandHandler<RetryScreeningCommand, ReviewApplicationResponse> handler,
        CancellationToken ct
    )
    {
        var application = await handler.HandleAsync(new(UserId, id), ct);
        return Ok(ApiResponse<ReviewApplicationResponse>.Ok(application));
    }

    /// <summary>Assigns a SUPPLEMENT evidence file to a target criterion group (CV or EV-01…EV-05).</summary>
    /// <remarks>
    /// Only allowed on SUPPLEMENT evidence files while the application is claimed in review; auto-resolves open
    /// SYS_UNCLASSIFIED_SUPPLEMENT points for that file once grouped.
    /// </remarks>
    /// <response code="200">The application with updated evidence metadata and screening points.</response>
    /// <response code="400">INVALID_EVIDENCE_CODE or EVIDENCE_GROUP_ASSIGN_NOT_ALLOWED.</response>
    /// <response code="403">Missing the ExpertReview permission.</response>
    /// <response code="404">APPLICATION_NOT_FOUND or EVIDENCE_NOT_FOUND.</response>
    /// <response code="409">APPLICATION_NOT_IN_REVIEW or REVIEW_NOT_CLAIMED.</response>
    /// <response code="503">SESSION_CHECK_UNAVAILABLE: the session could not be checked.</response>
    [HttpPut("{id:guid}/evidence/{evidenceId:guid}/group"), RequireSessionCheck]
    public async Task<IActionResult> AssignSupplementGroup(
        Guid id,
        Guid evidenceId,
        AssignSupplementGroupRequest r,
        [FromServices]
            ICommandHandler<AssignSupplementGroupCommand, ReviewApplicationResponse> handler,
        CancellationToken ct
    )
    {
        var application = await handler.HandleAsync(r.ToCommand(UserId, id, evidenceId), ct);
        return Ok(ApiResponse<ReviewApplicationResponse>.Ok(application));
    }
}
