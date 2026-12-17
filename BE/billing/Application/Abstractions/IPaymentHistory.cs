using Caps.Billing.Domain;

namespace Caps.Billing.Application.Abstractions;

public interface IPaymentHistory
{
    Task<IReadOnlyList<PaymentTransaction>> ListRecentAsync(Guid userId, CancellationToken ct);
}
