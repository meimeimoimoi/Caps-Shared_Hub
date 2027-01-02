using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.Common;
using Caps.Billing.Domain;
using Caps.Common.Application;

namespace Caps.Billing.Application.Features.Escrows;

/// <summary>
/// The workflow service settles a completed review case with the split it computed: a late delivery's
/// refund to the client, the platform fee and the expert's payout.
/// </summary>
public sealed record SettleCaseEscrowCommand(
    Guid ReviewCaseId,
    Guid ExpertUserId,
    long UserRefund,
    long PlatformFee,
    long ExpertPayout,
    string? ExpertEmail = null,
    DateTimeOffset? RefundFrom = null
);

/// <summary>
/// Returns the refund to the client's balance, takes the rest out of held credits and creates the expert's
/// pending payout, in one transaction. A settled escrow counts as done, so a retry never pays twice.
/// </summary>
public sealed class SettleCaseEscrowHandler(
    IEscrowRepository escrows,
    ICreditWalletRepository wallets,
    ICreditLedgerRepository ledger,
    ISettlementRepository settlements,
    IBankAccountRepository bankAccounts,
    ICasePayerEmail payers,
    IBillingUserLock userLock,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IBillingNotificationOutbox outbox,
    SuspendedPayouts suspended,
    ICommandHandler<EndCaseReviewCommand> resplit
) : ICommandHandler<SettleCaseEscrowCommand>
{
    public async Task HandleAsync(SettleCaseEscrowCommand command, CancellationToken ct)
    {
        if (await SettleAsync(command, ct))
            return;
        // Settled before, but the workflow failed to save that outcome, so the case went on and decided again
        // (AUD-006). Its new split replaces the old one the way an admin's reviewed split does: unsent payouts
        // change, money already sent counts and is never taken back, staff still send every payout.
        await resplit.HandleAsync(
            new(
                command.ReviewCaseId,
                command.ExpertUserId,
                command.UserRefund,
                command.PlatformFee,
                command.ExpertPayout,
                command.ExpertEmail,
                command.RefundFrom
            ),
            ct
        );
    }

    /// <summary>Settles a held escrow. False when it was settled before with another split.</summary>
    private async Task<bool> SettleAsync(SettleCaseEscrowCommand command, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        // Same lock order as the payment webhook: the row first, then the user
        var escrow =
            await escrows.LockByReviewCaseAsync(command.ReviewCaseId, ct)
            ?? throw BillingErrors.EscrowNotFound();
        if (escrow.Status != EscrowStatus.Held)
        {
            var done =
                await settlements.LockWithPayoutsAsync(command.ReviewCaseId, ct)
                ?? throw BillingErrors.EscrowNotHeld();
            // A retry of the same split is done
            var same =
                done.UserRefundAmount == command.UserRefund
                && done.PlatformFeeAmount == command.PlatformFee
                && done.ExpertPayoutAmount == command.ExpertPayout;
            // A refunded fee is never turned into a payout here; only a released one is split again
            if (!same && escrow.Status != EscrowStatus.Released)
                throw BillingErrors.EscrowNotHeld();
            return same;
        }
        var now = clock.GetUtcNow();
        var settlement = Settlement.ForSplit(
            escrow,
            command.UserRefund,
            command.PlatformFee,
            command.ExpertPayout,
            now
        );
        escrow.Release(now);

        await userLock.AcquireAsync(escrow.UserId, ct);
        var wallet =
            await wallets.FindForUpdateAsync(escrow.UserId, ct)
            ?? throw new InvalidOperationException($"Escrow {escrow.Id} has no wallet.");
        // The fee was paid by bank: all of it leaves the wallet; the client's share goes back by transfer
        wallet.ReleaseHeld(escrow.Amount, now);
        ledger.Add(CreditLedger.EscrowRelease(wallet, escrow, now));
        if (settlement.UserRefundAmount > 0)
        {
            var clientAccounts = await bankAccounts.ListAsync(escrow.UserId, ct);
            var refund = PayoutTransaction.ToClient(
                settlement,
                escrow.UserId,
                clientAccounts.FirstOrDefault(x => x.IsDefault),
                now,
                command.RefundFrom,
                recipientEmail: await payers.FindPayerEmailAsync(
                    escrow.ReviewCaseId,
                    escrow.UserId,
                    ct
                )
            );
            settlement.PayoutTransactions.Add(refund);
            await suspended.HoldIfSuspendedAsync(refund, now, ct);
            PayoutNotices.Enqueue(outbox, refund, now);
        }
        if (settlement.ExpertPayoutAmount > 0)
        {
            var accounts = await bankAccounts.ListAsync(command.ExpertUserId, ct);
            var account = accounts.FirstOrDefault(x => x.IsDefault);
            var payout = PayoutTransaction.ToExpert(
                settlement,
                command.ExpertUserId,
                command.ExpertEmail,
                account,
                now
            );
            settlement.PayoutTransactions.Add(payout);
            await suspended.HoldIfSuspendedAsync(payout, now, ct);
            PayoutNotices.Enqueue(outbox, payout, now);
        }
        settlements.Add(settlement);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return true;
    }
}
