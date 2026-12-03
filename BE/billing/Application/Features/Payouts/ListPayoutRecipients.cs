using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.DTOs.Responses;
using Caps.Common.Application;

namespace Caps.Billing.Application.Features.Payouts;

/// <summary>Who the payout table holds orders for, for the staff filter.</summary>
public sealed record ListPayoutRecipientsQuery;

/// <summary>Only people with payouts: the filter never offers someone who would show an empty table.</summary>
public sealed class ListPayoutRecipientsHandler(IPayoutRepository payouts)
    : IQueryHandler<ListPayoutRecipientsQuery, IReadOnlyList<PayoutRecipientResponse>>
{
    public Task<IReadOnlyList<PayoutRecipientResponse>> HandleAsync(
        ListPayoutRecipientsQuery query,
        CancellationToken ct
    ) => payouts.ListRecipientsAsync(ct);
}
