using Caps.Billing.Application.Abstractions;
using Caps.Billing.Domain;
using Microsoft.EntityFrameworkCore;

namespace Caps.Billing.Infrastructure.Persistence;

/// <summary>EF Core store for settlements; payouts in the collection are inserted with them.</summary>
public sealed class SettlementRepository(BillingDbContext db)
    : ISettlementRepository,
        ISettlementDateReader
{
    public void Add(Settlement settlement) => db.Settlements.Add(settlement);

    public Task<DateTimeOffset?> FindAsync(Guid reviewCaseId, CancellationToken ct) =>
        db
            .Settlements.AsNoTracking()
            .Where(row => row.ReviewCaseId == reviewCaseId)
            .Select(row => (DateTimeOffset?)row.SettledAt)
            .SingleOrDefaultAsync(ct);

    public Task<Settlement?> FindByReviewCaseAsync(Guid reviewCaseId, CancellationToken ct) =>
        db.Settlements.AsNoTracking().SingleOrDefaultAsync(x => x.ReviewCaseId == reviewCaseId, ct);

    public async Task<Settlement?> LockWithPayoutsAsync(Guid reviewCaseId, CancellationToken ct)
    {
        var settlement = await db.Settlements.SingleOrDefaultAsync(
            x => x.ReviewCaseId == reviewCaseId,
            ct
        );
        if (settlement is not null)
        {
            // Tracking fills settlement.PayoutTransactions
            await db
                .PayoutTransactions.FromSqlInterpolated(
                    $"SELECT * FROM billing.payout_transaction WHERE settlement_id = {settlement.Id} FOR UPDATE"
                )
                .LoadAsync(ct);
        }
        return settlement;
    }
}
