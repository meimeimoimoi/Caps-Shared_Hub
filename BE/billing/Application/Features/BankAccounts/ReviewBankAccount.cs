using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.Common;
using Caps.Billing.Application.DTOs.Responses;
using Caps.Billing.Domain;
using Caps.Common.Application;
using Caps.Contracts;

namespace Caps.Billing.Application.Features.BankAccounts;

/// <summary>Staff verify an UNVERIFIED bank account or reject it with a reason.</summary>
public sealed record ReviewBankAccountCommand(
    Guid AccountId,
    Guid StaffId,
    bool Verified,
    string? Reason
);

/// <summary>
/// A one-time decision: only VERIFIED accounts receive payouts, and a REJECTED account stays rejected (the
/// expert links another one). Takes the owner's user lock like every bank account change.
/// </summary>
public sealed class ReviewBankAccountHandler(
    IBankAccountRepository accounts,
    IAccountNumberProtector protector,
    IBillingUserLock userLock,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IPayoutRepository payouts,
    IBillingNotificationOutbox outbox
) : ICommandHandler<ReviewBankAccountCommand, ReviewBankAccountResponse>
{
    public async Task<ReviewBankAccountResponse> HandleAsync(
        ReviewBankAccountCommand command,
        CancellationToken ct
    )
    {
        var owner =
            (await accounts.FindAsync(command.AccountId, ct))?.UserId
            ?? throw BillingErrors.BankAccountNotFound();

        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        await userLock.AcquireAsync(owner, ct);
        // Read again under the lock: the expert may have removed it meanwhile
        var account =
            (await accounts.ListForUpdateAsync(owner, ct)).FirstOrDefault(x =>
                x.Id == command.AccountId
            ) ?? throw BillingErrors.BankAccountNotFound();
        var now = clock.GetUtcNow();
        if (command.Verified)
        {
            account.Verify(command.StaffId, now);
            // Payouts still waiting for a verified account go to the default one; their deadline starts now
            if (account.IsDefault)
            {
                foreach (var payout in await payouts.ListUnsentForAsync(owner, ct))
                {
                    if (payout.BankAccount is not { IsVerified: true })
                    {
                        payout.UseAccount(account, now);
                    }
                }
            }
        }
        else
        {
            account.Reject(command.StaffId, command.Reason, now);
            // A client's account takes refunds, so their notice says refund, not income
            var forRefund = account.OwnerKind == BankAccountOwnerKind.Client;
            if (forRefund)
            {
                outbox.Enqueue(
                    new ClientRefundAccountRejectedEvent(
                        Guid.NewGuid(),
                        owner,
                        account.OwnerEmail,
                        account.BankName,
                        account.AccountLast4,
                        account.RejectionReason,
                        now
                    ),
                    now
                );
            }
            else
            {
                outbox.Enqueue(
                    new ExpertBankAccountRejectedEvent(
                        Guid.NewGuid(),
                        owner,
                        account.OwnerEmail,
                        account.BankName,
                        account.AccountLast4,
                        account.RejectionReason,
                        now
                    ),
                    now
                );
            }
        }
        // Only the last 4 digits: the audit log never holds a full account number
        BillingAudit.Record(
            outbox,
            BillingAudit.BankAccount,
            account.Id,
            command.Verified ? "BANK_ACCOUNT_VERIFIED" : "BANK_ACCOUNT_REJECTED",
            command.StaffId,
            now,
            new
            {
                ownerUserId = owner,
                bankName = account.BankName,
                accountLast4 = account.AccountLast4,
                holderName = account.AccountHolderName,
                reason = account.RejectionReason,
            }
        );
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ReviewBankAccountResponse.From(
            account,
            protector.TryReveal(account.AccountNumberEnc, account.Id)
                ?? ReviewBankAccountResponse.UnavailableAccountNumber
        );
    }
}
