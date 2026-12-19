using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>Clients' compensation claims; a case has at most one that was not refused.</summary>
public interface ICompensationClaimRepository
{
    /// <summary>The case's latest claim, tracked; null when the client never claimed.</summary>
    Task<CompensationClaim?> FindLatestAsync(Guid reviewCaseId, CancellationToken ct);

    /// <summary>Tracks a new claim.</summary>
    void Add(CompensationClaim claim);

    /// <summary>Claims with their cases, untracked: the running ones oldest first, or the ended ones newest first.</summary>
    Task<IReadOnlyList<(CompensationClaim Claim, ReviewCase Case)>> ListAsync(
        bool open,
        CancellationToken ct
    );
}
