using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Expert.Api.DTOs.Requests;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Application.Features.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Expert.Api.Controllers;

/// <summary>
/// The signed-in expert's own prices: price, delivery time and what the expert receives. Like the other
/// expert "me" endpoints it only needs a session: the EXPERT role is never granted on approval, so Gate 2
/// (approved for the service) is checked by the domain instead of a permission.
/// </summary>
[ApiController, Authorize(Policy = "AuthSession"), Route("api/v1/experts/me/services")]
public sealed class ServicesController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Lists every service open for pricing with its platform fee and the expert's price.</summary>
    /// <remarks>
    /// Fee, turnaroundHours and netAmount are null for services the expert has not priced yet; limits are the
    /// price and turnaround ranges in force; pendingPlatformFee is an announced fee change.
    /// </remarks>
    /// <response code="200">One row per service that has a platform fee.</response>
    [HttpGet]
    public async Task<IActionResult> List(
        [FromServices] IQueryHandler<ListMyServicesQuery, IReadOnlyList<MyServiceResponse>> handler,
        CancellationToken ct
    )
    {
        var services = await handler.HandleAsync(new(UserId), ct);
        return Ok(ApiResponse<IReadOnlyList<MyServiceResponse>>.Ok(services));
    }

    /// <summary>Lists every price the expert saved for one service, most recent first.</summary>
    /// <remarks>The history is append-only; booked cases keep the price frozen on them.</remarks>
    /// <response code="200">Old and new price and turnaround of each save; empty before the first price.</response>
    [HttpGet("{serviceCode}/history")]
    public async Task<IActionResult> History(
        string serviceCode,
        [FromServices]
            IQueryHandler<
            ListMyServiceHistoryQuery,
            IReadOnlyList<ServiceOfferingChangeResponse>
        > handler,
        CancellationToken ct
    )
    {
        var history = await handler.HandleAsync(new(UserId, serviceCode), ct);
        return Ok(ApiResponse<IReadOnlyList<ServiceOfferingChangeResponse>>.Ok(history));
    }

    /// <summary>Takes one document type of a service at its own price, or stops taking it.</summary>
    /// <remarks>
    /// Prices are set per document type only: taking a type needs a fee in the admin's range, and a type with no
    /// saved choice is not taken. The first priced type opens the service; the lowest open price becomes its
    /// "from" price. Applies to new requests; booked cases keep their price. Taking a type reads the workflow
    /// service's catalog: the type must be open for review and the expert must hold one of its fields. Stopping
    /// a type is never checked.
    /// </remarks>
    /// <response code="200">The saved choice.</response>
    /// <response code="400">FEE_INVALID (missing when taken, or outside the admin's range) or DOCUMENT_TYPE_INVALID.</response>
    /// <response code="403">PRICING_NOT_ALLOWED: not approved for the service, or suspended.</response>
    /// <response code="409">OFFERING_CONFLICT: saved twice at the same time. DOCUMENT_TYPE_NOT_OPEN: no such
    /// type open for review. EXPERT_FIELD_MISSING: the expert holds none of the type's fields.</response>
    /// <response code="422">PLATFORM_FEE_NOT_SET: the service is not open for pricing yet.</response>
    /// <response code="503">SESSION_CHECK_UNAVAILABLE: the session could not be checked. DOCUMENT_TYPES_UNAVAILABLE:
    /// the workflow service could not be reached.</response>
    [HttpPut("{serviceCode}/types/{documentType}"), RequireSessionCheck]
    public async Task<IActionResult> SetType(
        string serviceCode,
        string documentType,
        SetDocumentTypeRequest r,
        [FromServices] ICommandHandler<SetMyDocumentTypeCommand, DocumentTypeOfferResponse> handler,
        CancellationToken ct
    )
    {
        var type = await handler.HandleAsync(
            // A code such as 03-2/TNDN reaches the route still escaped (%2F is not decoded in a route value)
            new(UserId, serviceCode, Uri.UnescapeDataString(documentType), r.Fee, r.Accepting),
            ct
        );
        return Ok(ApiResponse<DocumentTypeOfferResponse>.Ok(type));
    }

    /// <summary>Lists every document type choice the expert saved for one service, most recent first.</summary>
    /// <remarks>
    /// The history is append-only (BR-E20). A null fee means no price (not taken); booked cases keep the price
    /// frozen on them.
    /// </remarks>
    /// <response code="200">Old and new price and on/off of each save; empty before the first one.</response>
    [HttpGet("{serviceCode}/types/history")]
    public async Task<IActionResult> TypeHistory(
        string serviceCode,
        [FromServices]
            IQueryHandler<
            ListMyDocumentTypeHistoryQuery,
            IReadOnlyList<DocumentTypeOfferChangeResponse>
        > handler,
        CancellationToken ct
    )
    {
        var history = await handler.HandleAsync(new(UserId, serviceCode), ct);
        return Ok(ApiResponse<IReadOnlyList<DocumentTypeOfferChangeResponse>>.Ok(history));
    }
}
