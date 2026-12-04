using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.DTOs.Responses;
using Caps.Billing.Domain;
using Caps.Common.Application;
using Caps.Common.Domain;

namespace Caps.Billing.Application.Features.Payouts;

/// <summary>Lists payouts for staff, optionally only those in one status.</summary>
public sealed record ListPayoutsQuery(
    string? Status,
    int Page,
    int PageSize,
    string? SortBy = null,
    bool SortDescending = true,
    Guid? RecipientUserId = null,
    DateTimeOffset? From = null,
    DateTimeOffset? To = null,
    long? MinAmount = null,
    long? MaxAmount = null,
    string? PayoutType = null
);

/// <summary>By deadline unless staff sort by amount or creation time; released escrows create the payouts.</summary>
public sealed class ListPayoutsHandler(IPayoutRepository payouts, WorkCalendar calendar)
    : IQueryHandler<ListPayoutsQuery, PayoutPageResponse>
{
    public const int MaxPageSize = 100;

    public async Task<PayoutPageResponse> HandleAsync(ListPayoutsQuery query, CancellationToken ct)
    {
        if (query.Page < 1 || query.PageSize < 1 || query.PageSize > MaxPageSize)
            throw BillingErrors.InvalidPaging(MaxPageSize);
        var filter = new PayoutFilter(
            string.IsNullOrWhiteSpace(query.Status) ? null : query.Status.Trim().ToUpperInvariant(),
            query.RecipientUserId,
            // Staff pick Vietnam days; PostgreSQL timestamptz only takes UTC offsets
            query.From?.ToUniversalTime(),
            query.To?.ToUniversalTime(),
            query.MinAmount,
            query.MaxAmount,
            string.IsNullOrWhiteSpace(query.PayoutType)
                ? null
                : query.PayoutType.Trim().ToUpperInvariant()
        );
        var total = await payouts.CountAsync(filter, ct);
        if (query.SortBy is not ("amount" or "createdAt"))
        {
            // The deadline counts working days, which SQL does not know: order the matching payouts here.
            // ponytail: loads every matching payout; store due_at and sort in SQL if the queue reaches thousands
            var all = await payouts.ListAsync(filter, 0, int.MaxValue, ct);
            var byDeadline = all.OrderBy(DueRank)
                .ThenBy(x => x.DueAt(calendar) ?? x.TransferableFrom)
                .ThenByDescending(x => x.CompletedAt)
                .Skip((query.Page - 1) * query.PageSize)
                .Take(query.PageSize)
                .Select(x => PayoutResponse.From(x, calendar))
                .ToArray();
            return new PayoutPageResponse(byDeadline, query.Page, query.PageSize, total);
        }
        var page = await payouts.ListAsync(
            filter,
            (query.Page - 1) * query.PageSize,
            query.PageSize,
            ct,
            query.SortBy is "amount" or "createdAt" ? query.SortBy : "due",
            query.SortDescending
        );
        var items = page.Select(x => PayoutResponse.From(x, calendar)).ToArray();
        return new PayoutPageResponse(items, query.Page, query.PageSize, total);
    }

    /// <summary>
    /// Sendable orders first (by deadline, so overdue and near ones lead), then those waiting for an account or a
    /// hold review, then orders being sent, then sent ones.
    /// </summary>
    private static int DueRank(PayoutTransaction x) =>
        x.Status is PayoutStatus.Pending or PayoutStatus.Failed
            ? x.ReadyAt != null
                ? 0
                : 1
            : x.Status == PayoutStatus.Processing
                ? 2
                : 3;
}
