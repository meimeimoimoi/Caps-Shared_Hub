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
        string sortBy,
        bool descending,
        CancellationToken ct
    )
    {
        var rows = db
            .Settlements.AsNoTracking()
            .Where(x => x.SettledAt >= start && x.SettledAt < endBefore);
        IQueryable<Caps.Billing.Domain.Settlement> ordered;
        if (sortBy is "paid" or "refund" or "expert" or "fee")
        {
            var amounts = rows.Select(x => new
            {
                Row = x,
                Amount = sortBy == "refund" ? x.UserRefundAmount
                    : sortBy == "expert" ? x.ExpertPayoutAmount
                    : sortBy == "fee" ? x.PlatformFeeAmount
                    : x.UserRefundAmount + x.ExpertPayoutAmount + x.PlatformFeeAmount,
            });
            if (before is { } cursor)
            {
                var value = await amounts.Where(x => x.Row.Id == cursor.Id)
                    .Select(x => (long?)x.Amount).SingleOrDefaultAsync(ct);
                if (value is null)
                    return [];
                amounts = descending
                    ? amounts.Where(x => EF.Functions.LessThan(ValueTuple.Create(x.Amount, x.Row.Id), ValueTuple.Create(value.Value, cursor.Id)))
                    : amounts.Where(x => EF.Functions.GreaterThan(ValueTuple.Create(x.Amount, x.Row.Id), ValueTuple.Create(value.Value, cursor.Id)));
            }
            ordered = (descending
                ? amounts.OrderByDescending(x => x.Amount).ThenByDescending(x => x.Row.Id)
                : amounts.OrderBy(x => x.Amount).ThenBy(x => x.Row.Id)).Select(x => x.Row);
        }
        else
        {
            if (before is { } b)
            {
                rows = descending
                    ? rows.Where(x => EF.Functions.LessThan(ValueTuple.Create(x.SettledAt, x.Id), ValueTuple.Create(b.At, b.Id)))
                    : rows.Where(x => EF.Functions.GreaterThan(ValueTuple.Create(x.SettledAt, x.Id), ValueTuple.Create(b.At, b.Id)));
            }
            ordered = descending
                ? rows.OrderByDescending(x => x.SettledAt).ThenByDescending(x => x.Id)
                : rows.OrderBy(x => x.SettledAt).ThenBy(x => x.Id);
        }
        return await ordered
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
