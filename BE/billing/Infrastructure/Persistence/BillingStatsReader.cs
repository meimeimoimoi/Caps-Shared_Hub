using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.DTOs.Responses;
using Microsoft.EntityFrameworkCore;

namespace Caps.Billing.Infrastructure.Persistence;

/// <summary>EF Core queries behind the admin dashboard; nothing is tracked.</summary>
public sealed class BillingStatsReader(BillingDbContext db) : IBillingStatsReader
{
    public async Task<IReadOnlyList<SettlementAmounts>> ListSettlementsAsync(
        DateTimeOffset start,
        DateTimeOffset endBefore,
        CancellationToken ct
    ) =>
        await db
            .Settlements.AsNoTracking()
            .Where(x => x.SettledAt >= start && x.SettledAt < endBefore)
            .Select(x => new SettlementAmounts(
                x.SettledAt,
                x.ExpertPayoutAmount,
                x.PlatformFeeAmount,
                x.UserRefundAmount
            ))
            .ToListAsync(ct);

    public async Task<IReadOnlyList<RevenueCaseResponse>> ListRevenueAsync(
        DateTimeOffset start,
        DateTimeOffset endBefore,
        (DateTimeOffset At, Guid Id)? before,
        int take,
        CancellationToken ct
    )
    {
        var rows = db
            .Settlements.AsNoTracking()
            .Where(x => x.SettledAt >= start && x.SettledAt < endBefore);
        if (before is { } b)
        {
            // Row comparison (settled_at, id) < (@at, @id): walks the index, so page 20 000 costs as much as page 1
            rows = rows.Where(x =>
                EF.Functions.LessThan(
                    ValueTuple.Create(x.SettledAt, x.Id),
                    ValueTuple.Create(b.At, b.Id)
                )
            );
        }
        return await rows.OrderByDescending(x => x.SettledAt)
            .ThenByDescending(x => x.Id)
            .Take(take)
            .Select(x => new RevenueCaseResponse(
                x.Id,
                x.ReviewCaseId,
                x.SettledAt,
                x.UserRefundAmount + x.ExpertPayoutAmount + x.PlatformFeeAmount,
                x.UserRefundAmount,
                x.ExpertPayoutAmount,
                x.PlatformFeeAmount,
                x.ServiceCode,
                x.Outcome
            ))
            .ToListAsync(ct);
    }

    public async Task<(
        IReadOnlyList<RevenueGroupResponse> ByService,
        IReadOnlyList<RevenueGroupResponse> ByOutcome
    )> SummarizeRevenueAsync(DateTimeOffset start, DateTimeOffset endBefore, CancellationToken ct)
    {
        var range = db
            .Settlements.AsNoTracking()
            .Where(x => x.SettledAt >= start && x.SettledAt < endBefore);
        var byService = await range
            .GroupBy(x => x.ServiceCode)
            .Select(g => new RevenueGroupResponse(
                g.Key,
                g.Count(),
                g.Sum(x => x.UserRefundAmount),
                g.Sum(x => x.ExpertPayoutAmount),
                g.Sum(x => x.PlatformFeeAmount)
            ))
            .ToListAsync(ct);
        var byOutcome = await range
            .GroupBy(x => x.Outcome)
            .Select(g => new RevenueGroupResponse(
                g.Key,
                g.Count(),
                g.Sum(x => x.UserRefundAmount),
                g.Sum(x => x.ExpertPayoutAmount),
                g.Sum(x => x.PlatformFeeAmount)
            ))
            .ToListAsync(ct);
        return (byService, byOutcome);
    }

    public async Task<IReadOnlyList<StatusTotalResponse>> TotalEscrowsByStatusAsync(
        CancellationToken ct
    ) =>
        await db
            .Escrows.AsNoTracking()
            .GroupBy(x => x.Status)
            .Select(g => new StatusTotalResponse(g.Key, g.Count(), g.Sum(x => x.Amount)))
            .ToListAsync(ct);

    public async Task<IReadOnlyList<StatusTotalResponse>> TotalPayoutsByStatusAsync(
        CancellationToken ct
    ) =>
        await db
            .PayoutTransactions.AsNoTracking()
            .GroupBy(x => x.Status)
            .Select(g => new StatusTotalResponse(g.Key, g.Count(), g.Sum(x => x.Amount)))
            .ToListAsync(ct);
}
