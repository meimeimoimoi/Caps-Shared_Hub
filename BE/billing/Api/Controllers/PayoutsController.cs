using Caps.Billing.Application.DTOs.Responses;
using Caps.Billing.Application.Features.Payouts;
using Caps.Common.Api;
using Caps.Common.Application;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Billing.Api.Controllers;

/// <summary>The signed-in user's own payouts (an expert's earnings from settled cases).</summary>
[ApiController, Authorize(Policy = "AuthSession"), Route("api/v1/billing/payouts")]
public sealed class PayoutsController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Lists the caller's payouts newest first, with the paid and not-yet-paid totals.</summary>
    /// <remarks>
    /// page starts at 1, pageSize defaults to 20 and is at most 100. Bank details are the snapshot taken when the
    /// payout was created (last 4 digits only). Staff notes, provider errors and hold reasons are not returned.
    /// </remarks>
    /// <response code="200">The page with the total number of payouts and the amount totals.</response>
    /// <response code="400">INVALID_PAGING.</response>
    /// <response code="401">Missing, invalid or revoked access token.</response>
    [HttpGet]
    public async Task<IActionResult> List(
        [FromServices] IQueryHandler<ListMyPayoutsQuery, MyPayoutPageResponse> handler,
        CancellationToken ct,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        [FromQuery] string? sortBy = null,
        [FromQuery] bool sortDescending = true
    )
    {
        var payouts = await handler.HandleAsync(
            new(UserId, page, pageSize, sortBy, sortDescending),
            ct
        );
        return Ok(ApiResponse<MyPayoutPageResponse>.Ok(payouts));
    }
}
