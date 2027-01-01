using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.DTOs.Responses;
using Caps.Billing.Domain;
using Caps.Common.Application;
using Caps.Common.Domain;

namespace Caps.Billing.Application.Features.Payouts;

/// <summary>Lists the signed-in user's own payouts, newest first.</summary>
public sealed record ListMyPayoutsQuery(
    Guid UserId,
    int Page,
    int PageSize,
    string? SortBy = null,
    bool SortDescending = true
);

/// <summary>The expert's payout page: their transfers plus what was paid and what still waits.</summary>
public sealed class ListMyPayoutsHandler(IPayoutRepository payouts, WorkCalendar calendar)
    : IQueryHandler<ListMyPayoutsQuery, MyPayoutPageResponse>
{
    public async Task<MyPayoutPageResponse> HandleAsync(
        ListMyPayoutsQuery query,
        CancellationToken ct
    )
    {
        if (query.Page < 1 || query.PageSize < 1 || query.PageSize > ListPayoutsHandler.MaxPageSize)
            throw BillingErrors.InvalidPaging(ListPayoutsHandler.MaxPageSize);
        var filter = new PayoutFilter(null, query.UserId);
        var total = await payouts.CountAsync(filter, ct);
        var page = await payouts.ListAsync(
            filter,
            (query.Page - 1) * query.PageSize,
            query.PageSize,
            ct,
            query.SortBy is "amount" or "status" or "completedAt" ? query.SortBy : "createdAt",
            query.SortDescending
        );
        var sums = await payouts.SumByStatusForAsync(query.UserId, ct);
        var paid = sums.GetValueOrDefault(PayoutStatus.Succeeded);
        var unsent = sums.Values.Sum() - paid - sums.GetValueOrDefault(PayoutStatus.Cancelled);
        return new MyPayoutPageResponse(
            [.. page.Select(x => MyPayoutResponse.From(x, calendar))],
            query.Page,
            query.PageSize,
            total,
            paid,
            unsent
        );
    }
}
