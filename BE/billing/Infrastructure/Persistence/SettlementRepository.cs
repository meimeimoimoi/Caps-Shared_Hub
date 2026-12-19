using Caps.Billing.Application.Abstractions;
using Caps.Billing.Domain;
using Microsoft.EntityFrameworkCore;

namespace Caps.Billing.Infrastructure.Persistence;

/// <summary>EF Core store for settlements; payouts in the collection are inserted with them.</summary>
public sealed class SettlementRepository(BillingDbContext db) : ISettlementRepository
{
    public void Add(Settlement settlement) => db.Settlements.Add(settlement);

    public Task<Settlement?> FindByReviewCaseAsync(Guid reviewCaseId, CancellationToken ct) =>
        db.Settlements.AsNoTracking().SingleOrDefaultAsync(x => x.ReviewCaseId == reviewCaseId, ct);
}
