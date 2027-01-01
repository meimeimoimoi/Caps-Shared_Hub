using System.Globalization;
using Caps.Billing.Application.Abstractions;
using Caps.Billing.Domain;
using Caps.Common.Application;
using Caps.Contracts;

namespace Caps.Billing.Application.Common;

/// <summary>
/// Shared by the payment webhook and the top-up status poll. Repeated or concurrent calls are safe: the payment
/// row is locked, an already succeeded payment is skipped, and the ledger's idempotency key is unique.
/// </summary>
public sealed class TopupCrediting(
    IPaymentTransactionRepository payments,
    ICreditWalletRepository wallets,
    ICreditLedgerRepository ledger,
    IEscrowRepository escrows,
    IBillingUserLock userLock,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IBillingNotificationOutbox outbox,
    IPayoutRepository payouts,
    IBankAccountRepository bankAccounts,
    SuspendedPayouts suspended
) : ITopupCrediting
{
    public async Task CreditAsync(PaymentNotice notice, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var payment = await payments.LockByOrderCodeAsync(
            notice.OrderCode.ToString(CultureInfo.InvariantCulture),
            ct
        );
        if (
            payment is null or { Status: PaymentStatus.Succeeded or PaymentStatus.Refunded }
            || notice.Amount < payment.Amount
        )
        {
            return;
        }

        var now = clock.GetUtcNow();
        payment.MarkSucceeded(notice.Amount, now);
        await userLock.AcquireAsync(payment.UserId, ct);
        // The case is already paid by another QR code: all of this money goes back
        if (
            payment is { Purpose: PaymentPurpose.CaseFee, ReviewCaseId: { } paidCaseId }
            && await escrows.LockByReviewCaseAsync(paidCaseId, ct) != null
        )
        {
            await SendBackAsync(payment, notice.Amount, now, ct);
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return;
        }
        if (notice.Amount > payment.Amount)
            await SendBackAsync(payment, notice.Amount - payment.Amount, now, ct);
        var wallet = await wallets.FindForUpdateAsync(payment.UserId, ct);
        if (wallet == null)
        {
            wallet = CreditWallet.Open(payment.UserId, now);
            wallets.Add(wallet);
        }
        wallet.Credit(payment.Amount, now);
        ledger.Add(CreditLedger.Topup(wallet, payment, now));
        // A case fee goes straight into escrow, so the client never spends credits by hand
        if (payment is { Purpose: PaymentPurpose.CaseFee, ReviewCaseId: { } reviewCaseId })
        {
            var escrow = Escrow.Hold(payment.UserId, reviewCaseId, payment.Amount, now);
            wallet.Hold(escrow.Amount, now);
            escrows.Add(escrow);
            ledger.Add(CreditLedger.EscrowHold(wallet, escrow, now));
            // Saved with the hold, so workflow always learns about money it holds
            outbox.Enqueue(
                new CaseFeePaidEvent(Guid.NewGuid(), reviewCaseId, payment.UserId, now),
                now
            );
        }
        try
        {
            await unitOfWork.SaveChangesAsync(ct);
        }
        catch (UniqueConstraintException)
        {
            // The ledger entry already exists: an earlier call credited this order
            return;
        }
        await tx.CommitAsync(ct);
    }

    public async Task SendBackUncreditedAsync(PaymentNotice notice, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var payment = await payments.LockByOrderCodeAsync(
            notice.OrderCode.ToString(CultureInfo.InvariantCulture),
            ct
        );
        if (payment == null)
            return;
        // Only a payment with its credit entry was kept. A second payment of a case was sent back whole and has
        // none, so money arriving on its link later is still found (AUD-001, 2026-12-30)
        var credited = await ledger.FindByIdempotencyKeyAsync(CreditLedger.TopupKey(payment), ct);
        var uncredited =
            notice.Amount
            - (credited is null ? 0 : payment.Amount)
            - await payments.SentBackAsync(payment.Id, ct);
        if (uncredited > 0)
        {
            payment.MarkRefunded();
            await SendBackAsync(payment, uncredited, clock.GetUtcNow(), ct);
        }
        else
        {
            payment.MarkFailed();
        }
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    // Joins the queue staff already send refunds from; the client hears it is not the case's own refund
    private async Task SendBackAsync(
        PaymentTransaction payment,
        long amount,
        DateTimeOffset now,
        CancellationToken ct
    )
    {
        var accounts = await bankAccounts.ListAsync(payment.UserId, ct);
        var refund = PayoutTransaction.ExtraToClient(
            payment,
            amount,
            accounts.FirstOrDefault(x => x.IsDefault),
            now
        );
        payouts.Add(refund);
        await suspended.HoldIfSuspendedAsync(refund, now, ct);
        PayoutNotices.Enqueue(outbox, refund, now, "EXTRA_RECORDED");
    }
}
