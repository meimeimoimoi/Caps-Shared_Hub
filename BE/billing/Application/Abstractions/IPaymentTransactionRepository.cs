using Caps.Billing.Domain;

namespace Caps.Billing.Application.Abstractions;

/// <summary>Payments made through the payment provider.</summary>
public interface IPaymentTransactionRepository
{
    /// <summary>Locks the row (FOR UPDATE) so concurrent notifications for one order run one at a time.</summary>
    Task<PaymentTransaction?> LockByOrderCodeAsync(string orderCode, CancellationToken ct);

    /// <summary>Read-only, for display.</summary>
    Task<PaymentTransaction?> FindAsync(Guid id, CancellationToken ct);

    /// <summary>
    /// Read-only: payments created at or after <paramref name="since"/> that are still pending or, with
    /// <paramref name="closed"/>, no longer are.
    /// </summary>
    Task<IReadOnlyList<PaymentTransaction>> ListSinceAsync(
        DateTimeOffset since,
        bool closed,
        CancellationToken ct
    );

    /// <summary>How much of this payment already goes back to the client by bank.</summary>
    Task<long> SentBackAsync(Guid paymentId, CancellationToken ct);

    /// <summary>Read-only: the case's payments whose link may still be payable.</summary>
    Task<IReadOnlyList<PaymentTransaction>> ListPendingForCaseAsync(
        Guid reviewCaseId,
        CancellationToken ct
    );

    Task ClearCheckoutAsync(Guid id, CancellationToken ct);

    void Add(PaymentTransaction payment);
}
