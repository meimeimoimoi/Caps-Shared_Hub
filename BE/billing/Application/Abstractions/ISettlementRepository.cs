using Caps.Billing.Domain;

namespace Caps.Billing.Application.Abstractions;

/// <summary>Settlements, one per review case; their payouts are saved with them.</summary>
public interface ISettlementRepository
{
    void Add(Settlement settlement);

    /// <summary>How the case's escrow was settled; null while it is held.</summary>
    Task<Settlement?> FindByReviewCaseAsync(Guid reviewCaseId, CancellationToken ct);

    /// <summary>
    /// Tracked with its payouts, each row-locked (FOR UPDATE) until the transaction ends, so none is sent meanwhile.
    /// </summary>
    Task<Settlement?> LockWithPayoutsAsync(Guid reviewCaseId, CancellationToken ct);
}
