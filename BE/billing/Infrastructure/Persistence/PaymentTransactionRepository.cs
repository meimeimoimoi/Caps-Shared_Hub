using Caps.Billing.Application.Abstractions;
using Caps.Billing.Domain;
using Microsoft.EntityFrameworkCore;

namespace Caps.Billing.Infrastructure.Persistence;

/// <summary>EF Core store for provider payments.</summary>
public sealed class PaymentTransactionRepository(BillingDbContext db)
    : IPaymentTransactionRepository,
        IPaymentHistory,
        IActiveCheckout,
        ICasePayerEmail
{
    public Task<string?> FindPayerEmailAsync(
        Guid reviewCaseId,
        Guid userId,
        CancellationToken ct
    ) =>
        db
            .PaymentTransactions.AsNoTracking()
            .Where(p =>
                p.ReviewCaseId == reviewCaseId
                && p.UserId == userId
                && p.Purpose == PaymentPurpose.CaseFee
                && p.Status == PaymentStatus.Succeeded
                && p.PayerEmail != null
            )
            .OrderByDescending(p => p.PaidAt)
            .Select(p => p.PayerEmail)
            .FirstOrDefaultAsync(ct);

    public Task<Guid?> FindActiveAsync(
        Guid user,
        Guid? caseId,
        long? amount,
        DateTimeOffset now,
        CancellationToken ct
    ) =>
        db
            .PaymentTransactions.AsNoTracking()
            .Where(p =>
                p.UserId == user
                && p.Status == PaymentStatus.Pending
                && p.CheckoutUrl != null
                && p.CheckoutExpiresAt > now
                && p.ReviewCaseId == caseId
                && (
                    caseId.HasValue
                        ? p.Purpose == PaymentPurpose.CaseFee
                        : p.Purpose == PaymentPurpose.CreditTopup && p.Amount == amount
                )
            )
            .OrderByDescending(p => p.CreatedAt)
            .Select(p => (Guid?)p.Id)
            .FirstOrDefaultAsync(ct);

    public Task<PaymentTransaction?> LockByOrderCodeAsync(string orderCode, CancellationToken ct) =>
        db
            .PaymentTransactions.FromSqlInterpolated(
                $"SELECT * FROM billing.payment_transaction WHERE order_code = {orderCode} FOR UPDATE"
            )
            .SingleOrDefaultAsync(ct);

    public Task ClearCheckoutAsync(Guid id, CancellationToken ct) =>
        db
            .PaymentTransactions.Where(row => row.Id == id && row.CheckoutUrl != null)
            .ExecuteUpdateAsync(
                update => update.SetProperty(row => row.CheckoutUrl, (string?)null),
                ct
            );

    public Task<PaymentTransaction?> FindAsync(Guid id, CancellationToken ct) =>
        db.PaymentTransactions.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct);

    public async Task<IReadOnlyList<PaymentTransaction>> ListSinceAsync(
        DateTimeOffset since,
        bool closed,
        CancellationToken ct
    ) =>
        await db
            .PaymentTransactions.AsNoTracking()
            .Where(x => (x.Status != PaymentStatus.Pending) == closed && x.CreatedAt >= since)
            .ToListAsync(ct);

    public Task<long> SentBackAsync(Guid paymentId, CancellationToken ct) =>
        db.PayoutTransactions.Where(x => x.PaymentId == paymentId).SumAsync(x => x.Amount, ct);

    public async Task<IReadOnlyList<PaymentTransaction>> ListPendingForCaseAsync(
        Guid reviewCaseId,
        CancellationToken ct
    ) =>
        await db
            .PaymentTransactions.AsNoTracking()
            .Where(x => x.Status == PaymentStatus.Pending && x.ReviewCaseId == reviewCaseId)
            .ToListAsync(ct);

    public void Add(PaymentTransaction payment) => db.PaymentTransactions.Add(payment);

    public async Task<IReadOnlyList<PaymentTransaction>> ListRecentAsync(
        Guid userId,
        CancellationToken ct
    ) =>
        await db
            .PaymentTransactions.AsNoTracking()
            .Where(payment => payment.UserId == userId)
            .OrderByDescending(payment => payment.CreatedAt)
            .ThenByDescending(payment => payment.Id)
            .Take(100)
            .ToListAsync(ct);
}
