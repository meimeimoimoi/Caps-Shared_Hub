using Caps.Billing.Application.Abstractions;
using Caps.Common.Application;

namespace Caps.Billing.Application.Features.Wallet;

/// <summary>Requests recent payments for the current account.</summary>
/// <summary>Requests recent payments for the current account.</summary>
public sealed record GetMyPaymentsQuery(Guid UserId);

/// <summary>Summarizes a payment and whether its checkout can be resumed.</summary>
/// <summary>Summarizes a payment and whether its checkout can be resumed.</summary>
public sealed record WalletPayment(
    Guid Id,
    string Purpose,
    Guid? ReviewCaseId,
    long Amount,
    string OrderCode,
    string Status,
    DateTimeOffset CreatedAt,
    bool CanResume
);

/// <summary>Lists recent payments and evaluates their current checkout status.</summary>
/// <summary>Lists recent payments and evaluates their current checkout status.</summary>
public sealed class GetMyPaymentsHandler(IPaymentHistory history, TimeProvider clock)
    : IQueryHandler<GetMyPaymentsQuery, IReadOnlyList<WalletPayment>>
{
    public async Task<IReadOnlyList<WalletPayment>> HandleAsync(
        GetMyPaymentsQuery query,
        CancellationToken ct
    )
    {
        var now = clock.GetUtcNow();
        var payments = await history.ListRecentAsync(query.UserId, ct);
        return payments
            .Select(payment => new WalletPayment(
                payment.Id,
                payment.Purpose,
                payment.ReviewCaseId,
                payment.Amount,
                payment.OrderCode,
                payment.DisplayStatus(now),
                payment.CreatedAt,
                payment.ActiveCheckout(now) is not null
            ))
            .ToArray();
    }
}
