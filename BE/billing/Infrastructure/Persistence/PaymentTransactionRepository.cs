using Caps.Billing.Application.Abstractions;
using Caps.Billing.Domain;
using Microsoft.EntityFrameworkCore;

namespace Caps.Billing.Infrastructure.Persistence;

/// <summary>EF Core store for provider payments.</summary>
public sealed class PaymentTransactionRepository(BillingDbContext db)
    : IPaymentTransactionRepository
{
    public Task<PaymentTransaction?> LockByOrderCodeAsync(string orderCode, CancellationToken ct) =>
        db
            .PaymentTransactions.FromSqlInterpolated(
                $"SELECT * FROM billing.payment_transaction WHERE order_code = {orderCode} FOR UPDATE"
            )
            .SingleOrDefaultAsync(ct);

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
}
