using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Api.DTOs.Requests;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Claims;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

/// <summary>
/// System admins follow compensation claims: check the papers, record the second expert's opinion and the outcome.
/// They never set the amount. The case's evidence and files are on the dispute routes.
/// </summary>
[ApiController, RequirePermission(Permission.DisputeResolve)]
[Route("api/v1/admin/review-cases")]
public sealed class AdminClaimsController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Returns the running claims, oldest first, or with closed=true the refused and ended ones.</summary>
    /// <response code="200">The claims (may be empty, at most 200).</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    [HttpGet("claims")]
    public async Task<IActionResult> List(
        [FromQuery] bool closed,
        [FromServices] IQueryHandler<ListClaimsQuery, AdminClaimResponse[]> handler,
        CancellationToken ct
    )
    {
        var claims = await handler.HandleAsync(new(closed), ct);
        return Ok(ApiResponse<AdminClaimResponse[]>.Ok(claims));
    }

    /// <summary>Returns the case's latest claim; data is null when there is none.</summary>
    /// <response code="200">The claim or null.</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND.</response>
    [HttpGet("{caseId:guid}/claim")]
    public async Task<IActionResult> Get(
        Guid caseId,
        [FromServices] IQueryHandler<GetClaimQuery, AdminClaimResponse?> handler,
        CancellationToken ct
    )
    {
        var claim = await handler.HandleAsync(new(null, caseId), ct);
        return Ok(ApiResponse<AdminClaimResponse?>.Ok(claim));
    }

    /// <summary>Accepts the claim's papers, or refuses them with a reason.</summary>
    /// <remarks>Accepting tells the expert, who has 5 working days to answer and can open the case's files again.</remarks>
    /// <response code="200">The claim, AWAITING_EXPERT or REJECTED.</response>
    /// <response code="400">TEXT_REQUIRED (a refusal without a note) or TEXT_TOO_LONG.</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND or CLAIM_NOT_FOUND.</response>
    /// <response code="409">CLAIM_STATUS_INVALID.</response>
    [HttpPost("{caseId:guid}/claim/check")]
    public async Task<IActionResult> Check(
        Guid caseId,
        CheckClaimRequest r,
        [FromServices] ICommandHandler<CheckClaimCommand, ClaimResponse> handler,
        CancellationToken ct
    )
    {
        var claim = await handler.HandleAsync(new(UserId, caseId, r.Accepted, r.Note), ct);
        return Ok(ApiResponse<ClaimResponse>.Ok(claim));
    }

    /// <summary>Records the second expert's opinion and starts the 30 days of negotiation.</summary>
    /// <remarks>Waits for the expert's answer, or for its 5 working days to end.</remarks>
    /// <response code="200">The claim, NEGOTIATING.</response>
    /// <response code="400">TEXT_REQUIRED.</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND or CLAIM_NOT_FOUND.</response>
    /// <response code="409">CLAIM_AWAITING_REPLY or CLAIM_STATUS_INVALID.</response>
    [HttpPost("{caseId:guid}/claim/opinion")]
    public async Task<IActionResult> RecordOpinion(
        Guid caseId,
        RecordClaimOpinionRequest r,
        [FromServices] ICommandHandler<RecordClaimOpinionCommand, ClaimResponse> handler,
        CancellationToken ct
    )
    {
        var claim = await handler.HandleAsync(new(UserId, caseId, r.Opinion), ct);
        return Ok(ApiResponse<ClaimResponse>.Ok(claim));
    }

    /// <summary>Records how the negotiation ended.</summary>
    /// <remarks>Agreed is also allowed right after the expert's answer, without a second opinion.</remarks>
    /// <response code="200">The claim, CLOSED.</response>
    /// <response code="400">TEXT_REQUIRED.</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND or CLAIM_NOT_FOUND.</response>
    /// <response code="409">CLAIM_STATUS_INVALID.</response>
    [HttpPost("{caseId:guid}/claim/close")]
    public async Task<IActionResult> Close(
        Guid caseId,
        CloseClaimRequest r,
        [FromServices] ICommandHandler<CloseClaimCommand, ClaimResponse> handler,
        CancellationToken ct
    )
    {
        var claim = await handler.HandleAsync(new(UserId, caseId, r.Agreed, r.Note), ct);
        return Ok(ApiResponse<ClaimResponse>.Ok(claim));
    }
}
