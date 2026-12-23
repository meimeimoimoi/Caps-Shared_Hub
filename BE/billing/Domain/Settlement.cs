using Caps.Common.Domain;

namespace Caps.Billing.Domain;

/// <summary>How an escrowed amount is split when a review case ends: refund, expert payout and platform fee.</summary>
public sealed class Settlement
{
    private Settlement() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid ReviewCaseId { get; private set; }
    public string Reason { get; private set; } = default!;
    public long UserRefundAmount { get; private set; }
    public long ExpertPayoutAmount { get; private set; }
    public long PlatformFeeAmount { get; private set; }
    public DateTimeOffset SettledAt { get; private set; }

    /// <summary>The service booked, as the workflow reports it after the case closes; null until then. Written only by the report (ExecuteUpdate).</summary>
    public string? ServiceCode { get; }

    /// <summary>The workflow's rule behind the split (COMPLETED for a normal completion); null until reported.</summary>
    public string? Outcome { get; }

    public ICollection<PayoutTransaction> PayoutTransactions { get; } = [];

    /// <summary>
    /// The whole escrow goes to the expert minus the platform fee, rounded down in the expert's favour.
    /// </summary>
    public static Settlement ForRelease(Escrow escrow, int platformFeePct, DateTimeOffset now)
    {
        if (platformFeePct is < 0 or > 100)
            throw BillingErrors.InvalidPlatformFee();
        var fee = escrow.Amount * platformFeePct / 100;
        return new()
        {
            ReviewCaseId = escrow.ReviewCaseId,
            Reason = SettlementReason.Released,
            ExpertPayoutAmount = escrow.Amount - fee,
            PlatformFeeAmount = fee,
            SettledAt = now,
        };
    }

    /// <summary>The whole escrow goes back to the payer's credits.</summary>
    public static Settlement ForRefund(Escrow escrow, DateTimeOffset now) =>
        new()
        {
            ReviewCaseId = escrow.ReviewCaseId,
            Reason = SettlementReason.Refunded,
            UserRefundAmount = escrow.Amount,
            SettledAt = now,
        };

    /// <summary>
    /// A split chosen by the workflow (a late delivery moves part of the expert's share back to the payer). The
    /// three parts must add up to the escrow, so no credit appears or disappears.
    /// </summary>
    public static Settlement ForSplit(
        Escrow escrow,
        long userRefund,
        long platformFee,
        long expertPayout,
        DateTimeOffset now
    )
    {
        if (
            userRefund < 0
            || platformFee < 0
            || expertPayout < 0
            || checked(userRefund + platformFee + expertPayout != escrow.Amount)
        )
        {
            throw BillingErrors.SettlementMismatch();
        }
        return new()
        {
            ReviewCaseId = escrow.ReviewCaseId,
            Reason = SettlementReason.Released,
            UserRefundAmount = userRefund,
            ExpertPayoutAmount = expertPayout,
            PlatformFeeAmount = platformFee,
            SettledAt = now,
        };
    }

    /// <summary>
    /// The admin's final split, the same one or another (2026-12-21). Unsent payouts get their new amount; money
    /// already sent counts, and a recipient never owes any back. Returns what still needs a new payout: the client's
    /// and the expert's part.
    /// </summary>
    public (long Client, long Expert) EndReview(
        long userRefund,
        long platformFee,
        long expertPayout,
        DateTimeOffset now
    )
    {
        if (
            userRefund < 0
            || platformFee < 0
            || expertPayout < 0
            || checked(userRefund + platformFee + expertPayout)
                != UserRefundAmount + PlatformFeeAmount + ExpertPayoutAmount
        )
        {
            throw BillingErrors.SettlementMismatch();
        }
        foreach (var payout in PayoutTransactions)
            payout.EndReview(now);
        if (userRefund == UserRefundAmount && expertPayout == ExpertPayoutAmount)
            return (0, 0);
        UserRefundAmount = userRefund;
        PlatformFeeAmount = platformFee;
        ExpertPayoutAmount = expertPayout;
        return (Owe(PayoutType.UserRefund, userRefund), Owe(PayoutType.ExpertPayout, expertPayout));

        long Owe(string type, long share)
        {
            var orders = PayoutTransactions
                .Where(x => x.PayoutType == type && x.Status != PayoutStatus.Cancelled)
                .ToList();
            // Its outcome is unknown yet: the admin decides again once PayOS answered
            if (orders.Any(x => x.Status == PayoutStatus.Processing))
                throw BillingErrors.PayoutNotTransferable();
            var rest = share - orders.Where(x => !x.CanTransfer).Sum(x => x.Amount);
            if (rest < 0)
                throw BillingErrors.PayoutAlreadySent();
            if (orders.SingleOrDefault(x => x.CanTransfer) is not { } unsent)
                return rest;
            if (unsent.Amount != rest)
                unsent.ChangeAmount(rest, now);
            return 0;
        }
    }
}

/// <summary>Why an escrow was settled.</summary>
public static class SettlementReason
{
    public const string Released = "RELEASED";
    public const string Refunded = "REFUNDED";
}
