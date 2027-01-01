using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.DTOs.Responses;
using Caps.Billing.Domain;
using Caps.Common.Application;

namespace Caps.Billing.Application.Features.Stats;

/// <summary>
/// One page of the cases settled from <paramref name="From"/> to <paramref name="To"/>, both days included, in
/// Vietnam time; <paramref name="Before"/> is the previous page's NextAt and NextId.
/// </summary>
public sealed record ListRevenueQuery(
    DateOnly From,
    DateOnly To,
    (DateTimeOffset At, Guid Id)? Before = null,
    string SortBy = "settledAt",
    bool Descending = true
);

/// <summary>
/// Settled cases with their split, newest first, a page at a time, so each revenue figure traces back to its
/// cases whatever their number. Keyset paging: every page costs the same, however deep.
/// </summary>
public sealed class ListRevenueHandler(IBillingStatsReader stats)
    : IQueryHandler<ListRevenueQuery, RevenuePageResponse>
{
    public const int PageSize = 50;

    public async Task<RevenuePageResponse> HandleAsync(ListRevenueQuery query, CancellationToken ct)
    {
        var (start, endBefore) = RevenueRange.Of(query.From, query.To);
        // One more than a page tells whether another page follows
        var rows = await stats.ListRevenueAsync(
            start,
            endBefore,
            query.Before is { } b ? (b.At.ToUniversalTime(), b.Id) : null,
            PageSize + 1,
            query.SortBy,
            query.Descending,
            ct
        );
        var items = rows.Take(PageSize).ToArray();
        var last = rows.Count > PageSize ? items[^1] : null;
        return new(items, last?.SettledAt, last?.Id);
    }
}

/// <summary>The UTC bounds of a range of Vietnam days, at most <see cref="MaxDays"/> long.</summary>
public static class RevenueRange
{
    public const int MaxDays = 366;

    public static (DateTimeOffset Start, DateTimeOffset EndBefore) Of(DateOnly from, DateOnly to)
    {
        if (to < from || to.DayNumber - from.DayNumber >= MaxDays)
            throw BillingErrors.InvalidDateRange(MaxDays);
        return (StartOf(from), StartOf(to.AddDays(1)));
    }

    // Midnight in Vietnam, sent in UTC because Npgsql rejects other offsets
    private static DateTimeOffset StartOf(DateOnly day) =>
        new DateTimeOffset(
            day.ToDateTime(TimeOnly.MinValue),
            StatMonths.VietnamOffset
        ).ToUniversalTime();
}
