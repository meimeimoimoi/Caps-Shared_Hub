using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Api.DTOs.Requests;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Claims;
using Caps.Workflow.Domain.Review;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

/// <summary>
/// A client's compensation claim for damage the tax authority found after they accepted the result. Separate from a
/// dispute: the platform keeps the evidence and the deadlines, the parties agree on the amount.
/// </summary>
[ApiController, Authorize, Route("api/v1/review-cases/{caseId:guid}/claim")]
public sealed class ReviewCaseClaimsController(ICurrentUser currentUser) : ControllerBase
{
    private const long UploadLimit = ReviewAttachment.MaxBytes + (64 * 1024);

    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Returns the case's latest claim; data is null when there is none.</summary>
    /// <remarks>The expert sees a claim only once an admin has accepted its papers.</remarks>
    /// <response code="200">The claim or null.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND (also when the caller is not a party).</response>
    [HttpGet]
    public async Task<IActionResult> Get(
        Guid caseId,
        [FromServices] IQueryHandler<GetClaimQuery, AdminClaimResponse?> handler,
        CancellationToken ct
    )
    {
        var found = await handler.HandleAsync(new(UserId, caseId), ct);
        return Ok(ApiResponse<ClaimResponse?>.Ok(found?.Claim));
    }

    /// <summary>Sends a claim with the tax authority's document (multipart form).</summary>
    /// <remarks>Client only, on a case that ended with a result; one per case unless an admin refused the last one.</remarks>
    /// <response code="200">The claim, SUBMITTED.</response>
    /// <response code="400">CLAIM_AMOUNT_INVALID, TEXT_REQUIRED, ATTACHMENT_REQUIRED, ATTACHMENT_TOO_LARGE or ATTACHMENT_TYPE_INVALID.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND (also when the caller is not the client).</response>
    /// <response code="409">CASE_STATUS_INVALID or CLAIM_EXISTS.</response>
    /// <response code="503">SESSION_CHECK_UNAVAILABLE.</response>
    [HttpPost, RequireSessionCheck]
    [RequestSizeLimit(UploadLimit), RequestFormLimits(MultipartBodyLengthLimit = UploadLimit)]
    public async Task<IActionResult> Submit(
        Guid caseId,
        [FromForm] SubmitClaimRequest r,
        [FromServices] ICommandHandler<SubmitClaimCommand, ClaimResponse> handler,
        CancellationToken ct
    )
    {
        // Size and format are checked by the domain from the bytes themselves
        await using var buffer = new MemoryStream();
        if (r.File != null)
        {
            await r.File.CopyToAsync(buffer, ct);
        }
        var claim = await handler.HandleAsync(
            new(
                UserId,
                caseId,
                r.Description,
                new(r.FineAmount, r.LateInterestAmount, r.FixingCostAmount),
                r.File?.FileName,
                buffer.ToArray()
            ),
            ct
        );
        return Ok(ApiResponse<ClaimResponse>.Ok(claim));
    }

    /// <summary>The expert answers the claim, once.</summary>
    /// <response code="200">The claim with the answer.</response>
    /// <response code="400">TEXT_REQUIRED.</response>
    /// <response code="404">REVIEW_CASE_NOT_FOUND (also when the caller is not the expert) or CLAIM_NOT_FOUND.</response>
    /// <response code="409">CLAIM_STATUS_INVALID: already answered, or not waiting for the expert.</response>
    /// <response code="503">SESSION_CHECK_UNAVAILABLE.</response>
    [HttpPost("reply"), RequireSessionCheck]
    public async Task<IActionResult> Reply(
        Guid caseId,
        ReplyToClaimRequest r,
        [FromServices] ICommandHandler<ReplyToClaimCommand, ClaimResponse> handler,
        CancellationToken ct
    )
    {
        var claim = await handler.HandleAsync(new(UserId, caseId, r.Reply), ct);
        return Ok(ApiResponse<ClaimResponse>.Ok(claim));
    }
}
