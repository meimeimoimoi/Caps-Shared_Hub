using Caps.Billing.Domain;

namespace Caps.Billing.Application.Abstractions;

/// <summary>Reads recent payment transactions for an individual account.</summary>
/// <summary>Reads recent payment transactions for an individual account.</summary>
public interface IPaymentHistory
{
    Task<IReadOnlyList<PaymentTransaction>> ListRecentAsync(Guid userId, CancellationToken ct);
}
