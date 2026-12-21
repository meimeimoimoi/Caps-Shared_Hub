using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Api.DTOs.Requests;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.OutcomeReviews;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

/// <summary>
/// "Look again at the outcome" (2026-12-21): when the system ended a case by a deadline, the party who lost by it may
/// ask a person to decide. The case's money waits until then.
/// </summary>
[ApiController, Authorize, Route("api/v1")]
public sealed class OutcomeReviewsController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Returns until when the caller may ask, and the request once there is one.</summary>
    /// <response code="200">askUntil is null when the caller may not ask; review is null when nobody asked.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND (also when the caller is not a party).</response>
    [HttpGet("review-cases/{caseId:guid}/outcome-review")]
    public async Task<IActionResult> GetMine(
        Guid caseId,
        [FromServices] IQueryHandler<GetMyOutcomeReviewQuery, MyOutcomeReviewResponse> handler,
        CancellationToken ct
    )
    {
        var mine = await handler.HandleAsync(new(UserId, caseId), ct);
        return Ok(ApiResponse<MyOutcomeReviewResponse>.Ok(mine));
    }

    /// <summary>Asks an admin to look again at how the case ended, once per case.</summary>
    /// <remarks>
    /// The client: 7 days after losing by silence (AUTO_CONFIRMED, TERMINATED). The expert: 1 working day after
    /// DELIVERY_OVERDUE.
    /// </remarks>
    /// <response code="200">The request, OPEN; none of the case's money is sent until the decision.</response>
    /// <response code="400">TEXT_REQUIRED.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND (also when the caller is not a party).</response>
    /// <response code="409">CASE_STATUS_INVALID, CASE_DEADLINE_PASSED or OUTCOME_REVIEW_EXISTS.</response>
    /// <response code="503">SERVICE_LINK_UNAVAILABLE.</response>
    [HttpPost("review-cases/{caseId:guid}/outcome-review")]
    public async Task<IActionResult> Ask(
        Guid caseId,
        RequestOutcomeReviewRequest r,
        [FromServices] ICommandHandler<RequestOutcomeReviewCommand, OutcomeReviewResponse> handler,
        CancellationToken ct
    )
    {
        var review = await handler.HandleAsync(new(UserId, caseId, r.Reason), ct);
        return Ok(ApiResponse<OutcomeReviewResponse>.Ok(review));
    }

    /// <summary>Returns the open requests, earliest deadline first, or with closed=true the decided ones.</summary>
    /// <response code="200">The requests (may be empty, at most 200).</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    [HttpGet("admin/review-cases/outcome-reviews")]
    [RequirePermission(Permission.DisputeResolve)]
    public async Task<IActionResult> List(
        [FromQuery] bool closed,
        [FromServices] IQueryHandler<ListOutcomeReviewsQuery, AdminOutcomeReviewResponse[]> handler,
        CancellationToken ct
    )
    {
        var reviews = await handler.HandleAsync(new(closed), ct);
        return Ok(ApiResponse<AdminOutcomeReviewResponse[]>.Ok(reviews));
    }

    /// <summary>Returns one case's request with the splits the admin may choose.</summary>
    /// <response code="200">The request; the case's evidence and files are on the dispute routes.</response>
    /// <response code="403">Missing the DisputeResolve permission.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND or OUTCOME_REVIEW_NOT_FOUND.</response>
    [HttpGet("admin/review-cases/{caseId:guid}/outcome-review")]
    [RequirePermission(Permission.DisputeResolve)]
    public async Task<IActionResult> Get(
        Guid caseId,
        [FromServices] IQueryHandler<GetOutcomeReviewQuery, AdminOutcomeReviewResponse> handler,
        CancellationToken ct
    )
    {
        var review = await handler.HandleAsync(new(caseId), ct);
        return Ok(ApiResponse<AdminOutcomeReviewResponse>.Ok(review));
    }

    /// <summary>Decides: keep the outcome (split null) or apply another row of the split table.</summary>
    /// <remarks>Final. Money already sent is never taken back; staff still send each payout themselves.</remarks>
    /// <response code="200">The decided request; splits starts with the final one.</response>
    /// <response code="400">TEXT_REQUIRED or OUTCOME_SPLIT_INVALID.</response>
    /// <response code="403">Missing the DisputeResolve permission, or ADMIN_IS_PARTY.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND or OUTCOME_REVIEW_NOT_FOUND.</response>
    /// <response code="409">OUTCOME_REVIEW_CLOSED, or PAYOUT_NOT_TRANSFERABLE: a transfer is under way.</response>
    /// <response code="503">SERVICE_LINK_UNAVAILABLE or SESSION_CHECK_UNAVAILABLE.</response>
    [HttpPost("admin/review-cases/{caseId:guid}/outcome-review/decision")]
    [RequirePermission(Permission.DisputeResolve), RequireSessionCheck]
    public async Task<IActionResult> Decide(
        Guid caseId,
        DecideOutcomeReviewRequest r,
        [FromServices]
            ICommandHandler<DecideOutcomeReviewCommand, AdminOutcomeReviewResponse> handler,
        CancellationToken ct
    )
    {
        var review = await handler.HandleAsync(new(UserId, caseId, r.Split, r.Note), ct);
        return Ok(ApiResponse<AdminOutcomeReviewResponse>.Ok(review));
    }
}
