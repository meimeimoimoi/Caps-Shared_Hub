using Caps.Billing.Application.Abstractions;
using Caps.Billing.Domain;

namespace Caps.Billing.Application.Common;

/// <summary>Holds a payout just created for a locked account, like the ones it already had when it was locked.</summary>
public sealed class SuspendedPayouts(ISuspendedAccounts accounts, IBillingUserLock userLock)
{
    /// <summary>Call inside the transaction that creates the payout, before its notice is queued.</summary>
    public async Task HoldIfSuspendedAsync(
        PayoutTransaction payout,
        DateTimeOffset now,
        CancellationToken ct
    )
    {
        // The lock event takes the same user lock: it either is visible here, or finds this payout afterwards
        await userLock.AcquireAsync(payout.RecipientUserId, ct);
        if (await accounts.FindAsync(payout.RecipientUserId, ct) is { } account)
        {
            payout.Hold(
                account.SuspendedBy,
                account.HoldReason,
                PayoutTransaction.MaxHoldReviewDays,
                now
            );
        }
    }
}
