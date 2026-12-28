using Caps.Billing.Application.Abstractions;
using Caps.Billing.Domain;

namespace Caps.Billing.Application.DTOs.Responses;

/// <summary>Credits held for a review case.</summary>
/// <param name="CreatedAt">When the client paid and the credits were held.</param>
/// <param name="RefundStatus">
/// A refunded escrow's transfer back to the client (PENDING, PROCESSING, SUCCEEDED, FAILED): the escrow is closed
/// at once, the money leaves when staff send it. Null without a refund transfer.
/// </param>
/// <param name="PayoutStatus">The released share's transfer to the expert, same states; null without one.</param>
/// <param name="TransferredAt">When the last of the case's transfers went through, once they all have.</param>
/// <param name="UserRefundAmount">The settled split: the client's refund; null while the fee is held.</param>
/// <param name="ExpertPayoutAmount">The settled split: the expert's payout; null while held.</param>
/// <param name="PlatformFeeAmount">The settled split: the platform fee; null while held.</param>
public sealed record EscrowResponse(
    string Id,
    string ReviewCaseId,
    string UserId,
    long Amount,
    string Status,
    DateTimeOffset UpdatedAt,
    DateTimeOffset CreatedAt,
    string? RefundStatus = null,
    string? PayoutStatus = null,
    DateTimeOffset? TransferredAt = null,
    long? UserRefundAmount = null,
    long? ExpertPayoutAmount = null,
    long? PlatformFeeAmount = null
)
{
    public static EscrowResponse From(
        Escrow x,
        IReadOnlyCollection<CaseTransfer>? transfers = null,
        Settlement? split = null
    )
    {
        transfers ??= [];
        var done =
            transfers.Count > 0 && transfers.All(t => t.Status == Domain.PayoutStatus.Succeeded);
        return new(
            x.Id.ToString(),
            x.ReviewCaseId.ToString(),
            x.UserId.ToString(),
            x.Amount,
            x.Status,
            x.UpdatedAt,
            x.CreatedAt,
            StatusOf(PayoutType.UserRefund),
            StatusOf(PayoutType.ExpertPayout),
            done ? transfers.Max(t => t.CompletedAt) : null,
            split?.UserRefundAmount,
            split?.ExpertPayoutAmount,
            split?.PlatformFeeAmount
        );

        // A reviewed case may have a part sent before and a part still to send: the unsent one counts
        string? StatusOf(string type) =>
            transfers
                .Where(t => t.PayoutType == type)
                .OrderBy(t => t.Status == Domain.PayoutStatus.Succeeded)
                .FirstOrDefault()
                ?.Status;
    }
}

/// <summary>One page of escrows with the total count, for the staff list.</summary>
public sealed record EscrowPageResponse(EscrowResponse[] Items, int Page, int PageSize, int Total);

/// <summary>How a closed escrow was split; <paramref name="Payout"/> is the expert's transfer, if any.</summary>
public sealed record SettlementResponse(
    string Id,
    EscrowResponse Escrow,
    string Reason,
    long UserRefundAmount,
    long ExpertPayoutAmount,
    long PlatformFeeAmount,
    DateTimeOffset SettledAt,
    PayoutResponse? Payout
)
{
    public static SettlementResponse From(Settlement x, Escrow escrow, PayoutResponse? payout) =>
        new(
            x.Id.ToString(),
            EscrowResponse.From(escrow),
            x.Reason,
            x.UserRefundAmount,
            x.ExpertPayoutAmount,
            x.PlatformFeeAmount,
            x.SettledAt,
            payout
        );
}
