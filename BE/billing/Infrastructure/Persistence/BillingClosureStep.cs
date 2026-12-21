using Caps.Billing.Domain;
using Caps.Common.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Caps.Billing.Infrastructure.Persistence;

/// <summary>Processes only the service-owned data of the paired synthetic account.</summary>
public sealed class BillingClosureStep(BillingDbContext db) : IFixtureClosureStep
{
    public string Service => "Billing";

    public async Task<FixtureReceipt> ProcessAsync(Guid subject, CancellationToken ct)
    {
        var wallet = await db
            .CreditWallets.AsNoTracking()
            .SingleOrDefaultAsync(w => w.UserId == subject, ct);
        if (wallet != null && (wallet.Balance != 0 || wallet.Held != 0))
            return new("Held", "WalletBalance");
        if (
            await db.Escrows.AnyAsync(e => e.UserId == subject && e.Status == EscrowStatus.Held, ct)
            || await db.PayoutTransactions.AnyAsync(
                p => p.RecipientUserId == subject && p.Status != PayoutStatus.Succeeded,
                ct
            )
            || await db.PaymentTransactions.AnyAsync(
                p => p.UserId == subject && p.Status == PaymentStatus.Pending,
                ct
            )
        )
        {
            return new("Held", "Reconciliation");
        }
        if (
            await db.CreditLedgers.AnyAsync(l => l.UserId == subject, ct)
            || await db.PaymentTransactions.AnyAsync(p => p.UserId == subject, ct)
            || await db.BankAccounts.AnyAsync(a => a.UserId == subject, ct)
            || await db.PayoutTransactions.AnyAsync(p => p.RecipientUserId == subject, ct)
            || await db.Escrows.AnyAsync(e => e.UserId == subject, ct)
        )
        {
            return new("Review", "FinancialRetention");
        }
        await db
            .CreditWallets.Where(w => w.UserId == subject && w.Balance == 0 && w.Held == 0)
            .ExecuteDeleteAsync(ct);
        return new("Confirmed", "NoFinancialRecords");
    }
}
