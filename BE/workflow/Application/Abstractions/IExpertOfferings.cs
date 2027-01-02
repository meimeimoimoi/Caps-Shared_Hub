using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>The expert service's current price for a service, read when a client requests a review.</summary>
public interface IExpertOfferings
{
    /// <summary>
    /// The active offering of the expert for the service with the current platform fee,
    /// or null when the expert does not sell it (not approved, suspended or not priced); EXPERT_FULL when the
    /// expert has no free slot.
    /// </summary>
    /// <param name="requesterUserId">
    /// Set only for a new booking: the expert service refuses an account that is an expert or has applied
    /// to be one (EXPERT_ACCOUNT_CANNOT_BOOK). Paying a case booked earlier leaves it null.
    /// </param>
    Task<ReviewOffer?> FindAsync(
        Guid expertProfileId,
        string serviceCode,
        CancellationToken ct,
        Guid? requesterUserId = null
    );
}
