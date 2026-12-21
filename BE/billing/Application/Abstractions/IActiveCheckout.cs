namespace Caps.Billing.Application.Abstractions;

/// <summary>Looks up a still-live checkout without copying its link or QR payload.</summary>
public interface IActiveCheckout
{
    Task<Guid?> FindActiveAsync(
        Guid user,
        Guid? caseId,
        long? amount,
        DateTimeOffset now,
        CancellationToken ct
    );
}
