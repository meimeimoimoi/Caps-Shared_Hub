using Caps.Billing.Application.Abstractions;
using Caps.Billing.Domain;
using Caps.Contracts;

namespace Caps.Billing.Application.Common;

/// <summary>Tells the expert what happened to a payout, once per status change that matters to them.</summary>
public static class PayoutNotices
{
    public static void Enqueue(
        IBillingNotificationOutbox outbox,
        PayoutTransaction payout,
        DateTimeOffset now,
        string? change = null
    )
    {
        change ??= payout.Status switch
        {
            // Created for a locked account: the expert hears it is held, not when it will be sent
            PayoutStatus.Pending
                when payout is { IsHeld: true, PayoutType: PayoutType.ExpertPayout } => "HELD",
            PayoutStatus.Pending => "RECORDED",
            PayoutStatus.Succeeded => "SUCCEEDED",
            PayoutStatus.Failed when payout.AttemptsExhausted => "ACCOUNT_NEEDED",
            PayoutStatus.Failed => "FAILED",
            _ => null,
        };
        // A client hears that the refund is recorded, sent, or failed (then they give the account again); a staff
        // hold stays internal
        if (
            change == null
            || (payout.PayoutType == PayoutType.UserRefund && change is "HELD" or "RELEASED")
        )
        {
            return;
        }
        outbox.Enqueue(
            new ExpertPayoutNoticeEvent(
                Guid.NewGuid(),
                payout.RecipientUserId,
                payout.RecipientEmail,
                payout.Id,
                payout.Amount,
                change,
                payout.TransferableFrom,
                now,
                payout.PayoutType
            ),
            now
        );
    }
}
