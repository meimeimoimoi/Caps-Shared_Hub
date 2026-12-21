using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>The money of a settled case while an admin looks again at how it ended; both calls are safe to repeat.</summary>
public interface IReviewedEscrows
{
    /// <summary>None of the case's unsent money leaves until the decision.</summary>
    Task StartReviewAsync(Guid reviewCaseId, CancellationToken ct);

    /// <summary>The unsent money goes by the case's final split, the same as before or another.</summary>
    Task EndReviewAsync(ReviewCase reviewCase, CancellationToken ct);
}
