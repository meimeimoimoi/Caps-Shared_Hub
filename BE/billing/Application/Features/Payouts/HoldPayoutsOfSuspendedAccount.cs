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
    Guid? ChangedBy
);

/// <summary>
/// Holds every unsent payout of a suspended account so staff cannot send it by mistake (advisor 2026-11-28:
/// pay the right person, never pay automatically). The admin who suspended the account is the approver and
/// review lasts the maximum 30 days. Lifting the suspension releases nothing: staff decide each payout.
/// Safe to run again on a redelivered event, since held payouts are skipped.
/// </summary>
public sealed class HoldPayoutsOfSuspendedAccountHandler(
    IPayoutRepository payouts,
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
        if (command.Status != "SUSPENDED" || command.ChangedBy is not { } admin)
            return 0;
        var reason = string.IsNullOrWhiteSpace(command.Reason)
            ? "Tài khoản chuyên gia bị khóa"
            : $"Tài khoản bị khóa: {command.Reason.Trim()}";
        var held = 0;
        foreach (var id in await payouts.ListUnsentIdsForAsync(command.UserId, ct))
        {
            await using var tx = await unitOfWork.BeginTransactionAsync(ct);
            // Read again under the lock: staff may have started sending it meanwhile
            var payout = await payouts.LockAsync(id, ct);
            if (payout is not { CanTransfer: true, IsHeld: false })
                continue;
            var now = clock.GetUtcNow();
            payout.Hold(admin, reason, PayoutTransaction.MaxHoldReviewDays, now);
            PayoutNotices.Enqueue(outbox, payout, now, "HELD");
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            held++;
        }
        return held;
    }
}
