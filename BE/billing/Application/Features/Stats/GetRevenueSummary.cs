using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.DTOs.Responses;
using Caps.Common.Application;

namespace Caps.Billing.Application.Features.Stats;

/// <summary>The totals of the cases settled from <paramref name="From"/> to <paramref name="To"/> (Vietnam days).</summary>
public sealed record GetRevenueSummaryQuery(DateOnly From, DateOnly To);

/// <summary>
/// Platform revenue and the money passed through, per service and per outcome, counted in the database so the
/// answer stays small whatever the number of cases.
/// </summary>
public sealed class GetRevenueSummaryHandler(IBillingStatsReader stats)
    : IQueryHandler<GetRevenueSummaryQuery, RevenueSummaryResponse>
{
    public async Task<RevenueSummaryResponse> HandleAsync(
        GetRevenueSummaryQuery query,
        CancellationToken ct
    )
    {
        var (start, endBefore) = RevenueRange.Of(query.From, query.To);
        var (byService, byOutcome) = await stats.SummarizeRevenueAsync(start, endBefore, ct);
        long refund = byService.Sum(x => x.UserRefund),
            expert = byService.Sum(x => x.ExpertPayout),
            fee = byService.Sum(x => x.PlatformFee);
        return new(
            byService.Sum(x => x.Cases),
            refund + expert + fee,
            refund,
            expert,
            fee,
            [.. byService.OrderByDescending(x => x.PlatformFee).ThenByDescending(x => x.Cases)],
            [.. byOutcome.OrderByDescending(x => x.PlatformFee).ThenByDescending(x => x.Cases)]
        );
    }
}
