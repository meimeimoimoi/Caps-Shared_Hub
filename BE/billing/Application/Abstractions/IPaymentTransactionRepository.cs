using Caps.Billing.Domain;

namespace Caps.Billing.Application.Abstractions;

/// <summary>Payments made through the payment provider.</summary>
public interface IPaymentTransactionRepository
{
    /// <summary>Locks the row (FOR UPDATE) so concurrent notifications for one order run one at a time.</summary>
    Task<PaymentTransaction?> LockByOrderCodeAsync(string orderCode, CancellationToken ct);

    /// <summary>Read-only, for display.</summary>
    Task<PaymentTransaction?> FindAsync(Guid id, CancellationToken ct);

    /// <summary>Read-only: payments still pending that were created at or after <paramref name="since"/>.</summary>
    Task<IReadOnlyList<PaymentTransaction>> ListPendingSinceAsync(
        DateTimeOffset since,
        CancellationToken ct
    );

    Task ClearCheckoutAsync(Guid id, CancellationToken ct);

    void Add(PaymentTransaction payment);
}
