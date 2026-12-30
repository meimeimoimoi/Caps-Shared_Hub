using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.Common;
using Caps.Billing.Domain;
using Caps.Common.Application;

namespace Caps.Billing.Application.Features.Payouts;

/// <summary>An account's status changed in auth; ChangedBy is the System Admin who made the change.</summary>
public sealed record HoldPayoutsOfSuspendedAccountCommand(
    Guid UserId,
    string Status,
    string? Reason,
    Guid? ChangedBy,
    DateTimeOffset ChangedAt
);

/// <summary>
/// Holds every unsent payout of a suspended account so staff cannot send it by mistake (advisor 2026-11-28:
/// pay the right person, never pay automatically). The admin who suspended the account is the approver and
/// review lasts the maximum 30 days. The lock is remembered, so payouts created later are held too. Lifting the suspension releases nothing: staff decide each payout.
/// Safe to run again on a redelivered event, since held payouts are skipped.
/// </summary>
public sealed class HoldPayoutsOfSuspendedAccountHandler(
    IPayoutRepository payouts,
    ISuspendedAccounts accounts,
    IBillingUserLock userLock,
    IBillingNotificationOutbox outbox,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<HoldPayoutsOfSuspendedAccountCommand, int>
{
    public async Task<int> HandleAsync(
        HoldPayoutsOfSuspendedAccountCommand command,
        CancellationToken ct
    )
    {
        // An announced lock is neither a lock nor a lift: the account still works and its money is held only once
        // the lock takes effect (SUSPENDED)
        if (command.Status == "LOCK_SCHEDULED")
            return 0;
        if (command.Status != "SUSPENDED")
        {
            await accounts.LiftAsync(command.UserId, command.ChangedAt, ct);
            return 0;
        }
        if (command.ChangedBy is not { } admin)
            return 0;
        await using (var saving = await unitOfWork.BeginTransactionAsync(ct))
        {
            await userLock.AcquireAsync(command.UserId, ct);
            await accounts.SaveAsync(
                SuspendedAccount.Of(command.UserId, command.Reason, admin, command.ChangedAt),
                ct
            );
            await saving.CommitAsync(ct);
        }
        // An old event delivered again after the lock was lifted holds nothing
        if (await accounts.FindAsync(command.UserId, ct) is not { } account)
            return 0;
        var held = 0;
        foreach (var id in await payouts.ListUnsentIdsForAsync(command.UserId, ct))
        {
            await using var tx = await unitOfWork.BeginTransactionAsync(ct);
            // Read again under the lock: staff may have started sending it meanwhile
            var payout = await payouts.LockAsync(id, ct);
            var now = clock.GetUtcNow();
            if (
                payout?.HoldForLockedAccount(account.SuspendedBy, account.HoldReason, now)
                is not true
            )
            {
                continue;
            }
            PayoutNotices.Enqueue(outbox, payout, now, "HELD");
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            held++;
        }
        return held;
    }
}
