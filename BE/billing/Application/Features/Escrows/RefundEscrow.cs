using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.Common;
using Caps.Billing.Application.DTOs.Responses;
using Caps.Billing.Domain;
using Caps.Common.Application;

namespace Caps.Billing.Application.Features.Escrows;

/// <summary>Returns a held case fee to the client by bank transfer (staff send it from the payout queue).</summary>
public sealed record RefundEscrowCommand(Guid ReviewCaseId);

/// <summary>Closes the escrow, takes the fee out of the wallet hold and records a refund transfer to the client.</summary>
public sealed class RefundEscrowHandler(
    IEscrowRepository escrows,
    ICreditWalletRepository wallets,
    ICreditLedgerRepository ledger,
    ISettlementRepository settlements,
    IBankAccountRepository bankAccounts,
    ICasePayerEmail payers,
    IBillingNotificationOutbox outbox,
    SuspendedPayouts suspended,
    IBillingUserLock userLock,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<RefundEscrowCommand, SettlementResponse>
{
    public async Task<SettlementResponse> HandleAsync(
        RefundEscrowCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        // Same lock order as the payment webhook: the row first, then the user
        var escrow =
            await escrows.LockByReviewCaseAsync(command.ReviewCaseId, ct)
            ?? throw BillingErrors.EscrowNotFound();
        var now = clock.GetUtcNow();
        escrow.Refund(now);

        await userLock.AcquireAsync(escrow.UserId, ct);
        var wallet =
            await wallets.FindForUpdateAsync(escrow.UserId, ct)
            ?? throw new InvalidOperationException($"Escrow {escrow.Id} has no wallet.");
        // The fee was paid by bank: it leaves the wallet and goes back by transfer, never as credits
        wallet.ReleaseHeld(escrow.Amount, now);
        ledger.Add(CreditLedger.EscrowRelease(wallet, escrow, now));
        var settlement = Settlement.ForRefund(escrow, now);
        var accounts = await bankAccounts.ListAsync(escrow.UserId, ct);
        var refund = PayoutTransaction.ToClient(
            settlement,
            escrow.UserId,
            accounts.FirstOrDefault(x => x.IsDefault),
            now,
            recipientEmail: await payers.FindPayerEmailAsync(escrow.ReviewCaseId, escrow.UserId, ct)
        );
        settlement.PayoutTransactions.Add(refund);
        await suspended.HoldIfSuspendedAsync(refund, now, ct);
        // The client hears it is recorded, and to add an account on the wallet page if they have none
        PayoutNotices.Enqueue(outbox, refund, now);
        settlements.Add(settlement);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return SettlementResponse.From(settlement, escrow, null);
    }
}
