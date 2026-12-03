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
            PayoutStatus.Pending => "RECORDED",
            PayoutStatus.Succeeded => "SUCCEEDED",
            PayoutStatus.Failed when payout.AttemptsExhausted => "ACCOUNT_NEEDED",
            PayoutStatus.Failed => "FAILED",
            _ => null,
        };
        // These notices speak to experts; a client's refund is not one
        // A client's refund only tells them it is recorded (add an account if none) and that it was sent
        if (
            change == null
            || (
                payout.PayoutType == PayoutType.UserRefund
                && change is not ("RECORDED" or "SUCCEEDED")
            )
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
