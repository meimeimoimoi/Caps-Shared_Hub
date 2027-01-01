using System.ComponentModel.DataAnnotations;
using Caps.Billing.Application.DTOs.Responses;
using Caps.Billing.Application.Features.Stats;
using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Billing.Api.Controllers;

/// <summary>Billing figures for the System Admin dashboard.</summary>
[ApiController, Route("api/v1/admin/billing/stats")]
[RequirePermission(Permission.PayoutManage), RequireSessionCheck]
public sealed class AdminBillingStatsController : ControllerBase
{
    /// <summary>Money settled per calendar month, plus escrow and payout totals per status.</summary>
    /// <remarks>
    /// Months follow Vietnam time (UTC+7), oldest first, and end with the current month, which is marked
    /// partial so it is not compared with a full month. months defaults to 12 and is at most 36. Amounts are
    /// in VND: expertPayout and platformFee come from released escrows, refunds from refunded ones.
    /// </remarks>
    /// <response code="200">The monthly periods and the current totals per status.</response>
    /// <response code="400">months is outside 1–36.</response>
    /// <response code="401">Missing, invalid or revoked access token.</response>
    /// <response code="403">The account lacks the PayoutManage permission.</response>
    /// <response code="503">SESSION_CHECK_UNAVAILABLE: the session could not be checked.</response>
    [HttpGet]
    public async Task<IActionResult> Get(
        [FromServices] IQueryHandler<GetBillingStatsQuery, BillingStatsResponse> handler,
        CancellationToken ct,
        [FromQuery, Range(1, StatMonths.MaxCount)] int months = 12
    )
    {
        var stats = await handler.HandleAsync(new(months), ct);
        return Ok(ApiResponse<BillingStatsResponse>.Ok(stats));
    }

    /// <summary>The cases settled in a date range and where their money went, a page at a time.</summary>
    /// <remarks>
    /// from and to are days (yyyy-MM-dd) in Vietnam time, both included, at most 366 days apart. Each row is one
    /// case, newest first, 50 per page: paid = userRefund + expertPayout + platformFee. Only platformFee is the
    /// platform's revenue; the refund and the expert's share are money passed through. For the next page pass the
    /// previous answer's nextAt as beforeAt and nextId as beforeId; both are null on the last page.
    /// </remarks>
    /// <response code="200">One page of settled cases.</response>
    /// <response code="400">INVALID_DATE_RANGE: to is before from, or the range is longer than 366 days.</response>
    /// <response code="401">Missing, invalid or revoked access token.</response>
    /// <response code="403">The account lacks the PayoutManage permission.</response>
    /// <response code="503">SESSION_CHECK_UNAVAILABLE: the session could not be checked.</response>
    [HttpGet("revenue")]
    public async Task<IActionResult> Revenue(
        [FromQuery, Required] DateOnly from,
        [FromQuery, Required] DateOnly to,
        [FromServices] IQueryHandler<ListRevenueQuery, RevenuePageResponse> handler,
        CancellationToken ct,
        [FromQuery] DateTimeOffset? beforeAt = null,
        [FromQuery] Guid? beforeId = null,
        [FromQuery, MaxLength(16)] string sortBy = "settledAt",
        [FromQuery] bool descending = true
    )
    {
        var before =
            beforeAt is { } at && beforeId is { } id ? (at, id) : ((DateTimeOffset, Guid)?)null;
        var page = await handler.HandleAsync(new(from, to, before, sortBy, descending), ct);
        return Ok(ApiResponse<RevenuePageResponse>.Ok(page));
    }

    /// <summary>Platform revenue and the money passed through in a date range, per service and per outcome.</summary>
    /// <remarks>
    /// Same range rules as GET revenue. Counted in the database: paid = userRefund + expertPayout + platformFee, and
    /// each list (byService, byOutcome) adds up to the totals. A null key is a case whose source is not known yet.
    /// </remarks>
    /// <response code="200">The totals of the range.</response>
    /// <response code="400">INVALID_DATE_RANGE: to is before from, or the range is longer than 366 days.</response>
    /// <response code="401">Missing, invalid or revoked access token.</response>
    /// <response code="403">The account lacks the PayoutManage permission.</response>
    /// <response code="503">SESSION_CHECK_UNAVAILABLE: the session could not be checked.</response>
    [HttpGet("revenue/summary")]
    public async Task<IActionResult> RevenueSummary(
        [FromQuery, Required] DateOnly from,
        [FromQuery, Required] DateOnly to,
        [FromServices] IQueryHandler<GetRevenueSummaryQuery, RevenueSummaryResponse> handler,
        CancellationToken ct
    )
    {
        var summary = await handler.HandleAsync(new(from, to), ct);
        return Ok(ApiResponse<RevenueSummaryResponse>.Ok(summary));
    }
}
