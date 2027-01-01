using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Expert.Api.DTOs.Requests;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Application.Features.ReviewCases;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Expert.Api.Controllers;

/// <summary>
/// Calls from the workflow service for review cases. They need the X-Internal-Key header instead of a user
/// token, and the gateway does not route them.
/// </summary>
[ApiController, RequireInternalKey, Route("internal/experts/{profileId:guid}")]
public sealed class InternalCasesController : ControllerBase
{
    /// <summary>The offer a new review case freezes: price, turnaround, platform fee and late rule.</summary>
    /// <response code="200">The expert sells the service now.</response>
    /// <response code="401">INTERNAL_KEY_INVALID.</response>
    /// <param name="requesterUserId">The client of a new booking; leave out when an existing case is paid.</param>
    /// <response code="404">EXPERT_NOT_BOOKABLE: not listed for this service (not approved, paused, unpriced).</response>
    /// <response code="409">EXPERT_ACCOUNT_CANNOT_BOOK: the requester is an expert or has applied to be one.</response>
    [HttpGet("offers/{serviceCode}")]
    public async Task<IActionResult> GetOffer(
        Guid profileId,
        string serviceCode,
        [FromQuery] Guid? requesterUserId,
        [FromServices] IQueryHandler<GetReviewOfferQuery, ReviewOfferResponse> handler,
        CancellationToken ct
    )
    {
        var offer = await handler.HandleAsync(new(profileId, serviceCode, requesterUserId), ct);
        return Ok(ApiResponse<ReviewOfferResponse>.Ok(offer));
    }

    /// <summary>The expert's name and contact email, for a notice to staff.</summary>
    /// <response code="200">The contact (either part may be null).</response>
    /// <response code="401">INTERNAL_KEY_INVALID.</response>
    /// <response code="404">EXPERT_NOT_FOUND.</response>
    [HttpGet("contact")]
    public async Task<IActionResult> GetContact(
        Guid profileId,
        [FromServices] IQueryHandler<GetExpertContactQuery, ExpertStaffContactResponse> handler,
        CancellationToken ct
    )
    {
        var contact = await handler.HandleAsync(new(profileId), ct);
        return Ok(ApiResponse<ExpertStaffContactResponse>.Ok(contact));
    }

    /// <summary>The expert accepted the case: it takes one slot. Safe to repeat for the same case.</summary>
    /// <response code="200">The case holds a slot; freeSlots is what the expert has left.</response>
    /// <response code="401">INTERNAL_KEY_INVALID.</response>
    /// <response code="409">EXPERT_FULL: no free slot; CASE_SLOT_CONFLICT: the case holds another expert's slot;
    /// EXPERT_ACCOUNT_NOT_ACTIVE: the account is locked or a lock is announced.</response>
    [HttpPut("slots/{reviewCaseId:guid}")]
    public async Task<IActionResult> TakeSlot(
        Guid profileId,
        Guid reviewCaseId,
        [FromServices] ICommandHandler<TakeCaseSlotCommand, int> handler,
        CancellationToken ct
    )
    {
        var freeSlots = await handler.HandleAsync(new(profileId, reviewCaseId), ct);
        return Ok(ApiResponse<CaseSlotResponse>.Ok(new(freeSlots)));
    }

    /// <summary>The case ended: its slot is free again. Safe to repeat.</summary>
    /// <response code="204">The case holds no slot now.</response>
    /// <response code="401">INTERNAL_KEY_INVALID.</response>
    [HttpDelete("slots/{reviewCaseId:guid}")]
    public async Task<IActionResult> ReleaseSlot(
        Guid profileId,
        Guid reviewCaseId,
        [FromServices] ICommandHandler<ReleaseCaseSlotCommand> handler,
        CancellationToken ct
    )
    {
        await handler.HandleAsync(new(profileId, reviewCaseId), ct);
        return NoContent();
    }

    /// <summary>The client rated the finished case: it counts into the expert's rating. Safe to repeat.</summary>
    /// <response code="204">The rating is counted (a repeat changes nothing).</response>
    /// <response code="401">INTERNAL_KEY_INVALID.</response>
    [HttpPut("ratings/{reviewCaseId:guid}")]
    public async Task<IActionResult> RecordRating(
        Guid profileId,
        Guid reviewCaseId,
        CaseRatingRequest request,
        [FromServices] ICommandHandler<RecordCaseRatingCommand> handler,
        CancellationToken ct
    )
    {
        await handler.HandleAsync(new(profileId, reviewCaseId, request.Stars), ct);
        return NoContent();
    }
}
