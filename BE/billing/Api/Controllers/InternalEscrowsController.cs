using Caps.Billing.Api.DTOs.Requests;
using Caps.Billing.Application.DTOs.Responses;
using Caps.Billing.Application.Features.Escrows;
using Caps.Billing.Application.Features.Payments;
using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Billing.Api.Controllers;

/// <summary>
/// Calls from the workflow service for review case money. They need the X-Internal-Key header instead of a
/// user token, and the gateway does not route them. Every call is safe to repeat.
/// </summary>
[ApiController, RequireInternalKey, Route("internal/escrows/{reviewCaseId:guid}")]
public sealed class InternalEscrowsController : ControllerBase
{
    /// <summary>Reads the recorded settlement timestamp for retention assessment.</summary>
    /// <response code="200">The timestamp, or null when Billing has no settlement.</response>
    [HttpGet("settlement-date")]
    public async Task<IActionResult> SettlementDate(
        Guid reviewCaseId,
        [FromServices] IQueryHandler<GetCaseSettlementDateQuery, DateTimeOffset?> handler,
        CancellationToken ct
    )
    {
        var settledAt = await handler.HandleAsync(new(reviewCaseId), ct);
        Response.Headers.CacheControl = "no-store";
        return Ok(new { CaseId = reviewCaseId, SettledAt = settledAt });
    }

    /// <summary>Holds the case fee from the client's credits; repeating the same hold succeeds.</summary>
    /// <response code="204">The fee is held.</response>
    /// <response code="400">INVALID_AMOUNT or a missing field.</response>
    /// <response code="401">INTERNAL_KEY_INVALID.</response>
    /// <response code="409">INSUFFICIENT_CREDITS; ESCROW_ALREADY_EXISTS: a different hold for this case.</response>
    [HttpPut]
    public async Task<IActionResult> Hold(
        Guid reviewCaseId,
        HoldCaseEscrowRequest r,
        [FromServices] ICommandHandler<HoldCaseEscrowCommand> handler,
        CancellationToken ct
    )
    {
        await handler.HandleAsync(r.ToCommand(reviewCaseId), ct);
        return NoContent();
    }

    /// <summary>Creates a PayOS payment link for the case fee; once paid, billing holds it in escrow itself.</summary>
    /// <response code="200">The payment link (checkoutUrl, qrCode).</response>
    /// <response code="401">INTERNAL_KEY_INVALID.</response>
    /// <response code="409">PAYMENT_ALREADY_SUCCEEDED: an earlier link of this case was paid meanwhile.</response>
    /// <response code="503">PAYMENT_UNAVAILABLE.</response>
    [HttpPost("payment")]
    public async Task<IActionResult> CreatePayment(
        Guid reviewCaseId,
        CreateCaseFeePaymentRequest r,
        [FromServices] ICommandHandler<CreateTopupCommand, TopupResponse> handler,
        CancellationToken ct
    )
    {
        var payment = await handler.HandleAsync(r.ToCommand(reviewCaseId), ct);
        return Ok(ApiResponse<TopupResponse>.Ok(payment));
    }

    /// <summary>Returns the whole fee to the client; repeating succeeds.</summary>
    /// <response code="204">The fee is back in the client's balance.</response>
    /// <response code="401">INTERNAL_KEY_INVALID.</response>
    /// <response code="404">ESCROW_NOT_FOUND.</response>
    /// <response code="409">ESCROW_NOT_HELD: already paid out to the expert.</response>
    [HttpPost("refund")]
    public async Task<IActionResult> Refund(
        Guid reviewCaseId,
        [FromServices] ICommandHandler<RefundCaseEscrowCommand> handler,
        CancellationToken ct
    )
    {
        await handler.HandleAsync(new(reviewCaseId), ct);
        return NoContent();
    }

    /// <summary>Settles a completed case with the workflow's split; repeating succeeds.</summary>
    /// <remarks>
    /// Another split for a case settled before (the workflow failed to save the first outcome) replaces it like
    /// an admin's reviewed split: unsent payouts change, money already sent is never taken back.
    /// </remarks>
    /// <response code="204">Refund returned, expert payout pending, platform fee recorded.</response>
    /// <response code="400">SETTLEMENT_MISMATCH: the parts do not add up to the held fee.</response>
    /// <response code="401">INTERNAL_KEY_INVALID.</response>
    /// <response code="404">ESCROW_NOT_FOUND.</response>
    /// <response code="409">ESCROW_NOT_HELD: already refunded, or an admin reviews the outcome; PAYOUT_ALREADY_SENT, PAYOUT_NOT_TRANSFERABLE or SETTLEMENT_EXPERT_MISMATCH for another split.</response>
    [HttpPost("settle")]
    public async Task<IActionResult> Settle(
        Guid reviewCaseId,
        SettleCaseEscrowRequest r,
        [FromServices] ICommandHandler<SettleCaseEscrowCommand> handler,
        CancellationToken ct
    )
    {
        await handler.HandleAsync(r.ToCommand(reviewCaseId), ct);
        return NoContent();
    }
}
