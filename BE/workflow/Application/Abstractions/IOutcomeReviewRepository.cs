using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>Requests to look again at how the system ended a case; a case has at most one.</summary>
public interface IOutcomeReviewRepository
{
    /// <summary>The case's review, tracked; null when nobody asked.</summary>
    Task<OutcomeReview?> FindByCaseAsync(Guid reviewCaseId, CancellationToken ct);

    /// <summary>Tracks a new review.</summary>
    void Add(OutcomeReview review);

    /// <summary>Reviews with their cases, untracked: the open ones earliest deadline first, or the decided ones newest first.</summary>
    Task<IReadOnlyList<(OutcomeReview Review, ReviewCase Case)>> ListAsync(
        bool open,
        CancellationToken ct
    );
}
