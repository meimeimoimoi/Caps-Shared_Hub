using Caps.Billing.Application.Abstractions;
using Caps.Common.Application;

namespace Caps.Billing.Application.Features.Payments;

/// <summary>Find a pending case payment or a wallet top-up for the exact requested amount.</summary>
public sealed record FindActiveCheckoutQuery(Guid UserId, Guid? CaseId, long? Amount);

/// <summary>Return only an identifier. The existing status endpoint verifies provider state before reuse.</summary>
public sealed record ActiveCheckoutResponse(Guid? PaymentId);

/// <summary>Only the owner can resume an order; provider and expiry checks remain mandatory.</summary>
public sealed class FindActiveCheckoutHandler(IActiveCheckout checkouts, TimeProvider clock)
    : IQueryHandler<FindActiveCheckoutQuery, ActiveCheckoutResponse>
{
    public async Task<ActiveCheckoutResponse> HandleAsync(
        FindActiveCheckoutQuery query,
        CancellationToken ct
    )
    {
        if (
            query.CaseId.HasValue == query.Amount.HasValue
            || query.CaseId == Guid.Empty
            || query.Amount <= 0
        )
        {
            throw CommonErrors.NotFound();
        }
        var id = await checkouts.FindActiveAsync(
            query.UserId,
            query.CaseId,
            query.Amount,
            clock.GetUtcNow(),
            ct
        );
        return new(id);
    }
}
