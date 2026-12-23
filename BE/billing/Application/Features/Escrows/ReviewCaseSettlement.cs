using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.Common;
using Caps.Billing.Domain;
using Caps.Common.Application;

namespace Caps.Billing.Application.Features.Escrows;

/// <summary>A party asked an admin to look again at how a settled case ended.</summary>
public sealed record StartCaseReviewCommand(Guid ReviewCaseId);

/// <summary>Stops the case's unsent payouts; one already sent is left alone.</summary>
public sealed class StartCaseReviewHandler(
    ISettlementRepository settlements,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<StartCaseReviewCommand>
{
    public async Task HandleAsync(StartCaseReviewCommand command, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var settlement =
            await settlements.LockWithPayoutsAsync(command.ReviewCaseId, ct)
            ?? throw BillingErrors.EscrowNotFound();
        settlement.StartReview(clock.GetUtcNow());
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }
}

/// <summary>The admin's final split of a reviewed case, the same as before or another.</summary>
public sealed record EndCaseReviewCommand(
    Guid ReviewCaseId,
    Guid ExpertUserId,
    long UserRefund,
    long PlatformFee,
    long ExpertPayout,
    string? ExpertEmail = null,
    DateTimeOffset? RefundFrom = null
);

/// <summary>
/// Lets the case's payouts go on with their final amounts and orders what is newly owed. Sending the same split
/// again changes nothing. Staff still send every payout themselves.
/// </summary>
public sealed class EndCaseReviewHandler(
    IEscrowRepository escrows,
    ISettlementRepository settlements,
    IPayoutRepository payouts,
    IBankAccountRepository bankAccounts,
    IBillingNotificationOutbox outbox,
    SuspendedPayouts suspended,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<EndCaseReviewCommand>
{
    public async Task HandleAsync(EndCaseReviewCommand command, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var escrow =
            await escrows.LockByReviewCaseAsync(command.ReviewCaseId, ct)
            ?? throw BillingErrors.EscrowNotFound();
        var settlement =
            await settlements.LockWithPayoutsAsync(command.ReviewCaseId, ct)
            ?? throw BillingErrors.EscrowNotFound();
        // A review changes the split, never who the expert is
        if (
            settlement.PayoutTransactions.Any(x =>
                x.PayoutType == PayoutType.ExpertPayout && x.RecipientUserId != command.ExpertUserId
            )
        )
        {
            throw BillingErrors.SettlementExpertMismatch();
        }
        var now = clock.GetUtcNow();
        var before = settlement.PayoutTransactions.ToDictionary(x => x.Id, x => x.Amount);
        var (client, expert) = settlement.EndReview(
            command.UserRefund,
            command.PlatformFee,
            command.ExpertPayout,
            now
        );
        // The recipient of an order whose amount changed hears the new one
        foreach (
            var changed in settlement.PayoutTransactions.Where(x =>
                x.CanTransfer && x.Amount != before[x.Id]
            )
        )
        {
            PayoutNotices.Enqueue(outbox, changed, now);
        }
        if (client > 0)
        {
            await OrderAsync(
                PayoutTransaction.ToClient(
                    settlement,
                    escrow.UserId,
                    await DefaultAccountAsync(escrow.UserId, ct),
                    now,
                    command.RefundFrom,
                    client
                )
            );
        }
        if (expert > 0)
        {
            await OrderAsync(
                PayoutTransaction.ToExpert(
                    settlement,
                    command.ExpertUserId,
                    command.ExpertEmail,
                    await DefaultAccountAsync(command.ExpertUserId, ct),
                    now,
                    expert
                )
            );
        }
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        async Task OrderAsync(PayoutTransaction payout)
        {
            payouts.Add(payout);
            await suspended.HoldIfSuspendedAsync(payout, now, ct);
            PayoutNotices.Enqueue(outbox, payout, now);
        }
    }

    private async Task<BankAccount?> DefaultAccountAsync(Guid userId, CancellationToken ct) =>
        (await bankAccounts.ListAsync(userId, ct)).FirstOrDefault(x => x.IsDefault);
}
