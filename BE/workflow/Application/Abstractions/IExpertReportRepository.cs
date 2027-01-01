using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>Reports about experts; a case has at most one from the client and one from the system.</summary>
public interface IExpertReportRepository
{
    /// <summary>One report of the case, tracked so closing it is saved.</summary>
    Task<ExpertReport?> FindAsync(Guid reviewCaseId, Guid reportId, CancellationToken ct);

    /// <summary>True when this person already reported the case; a system report has no reporter.</summary>
    Task<bool> ExistsAsync(Guid reviewCaseId, Guid reporterUserId, CancellationToken ct);

    /// <summary>
    /// Open reports newest first, or closed ones most recently closed first, with their cases; untracked, at most 200.
    /// </summary>
    Task<IReadOnlyList<(ExpertReport Report, ReviewCase Case)>> ListAsync(
        bool open,
        CancellationToken ct
    );

    /// <summary>The expert's cases in one of the given statuses, untracked.</summary>
    Task<IReadOnlyList<ReviewCase>> ListStuckAsync(
        Guid expertUserId,
        IReadOnlyCollection<string> statuses,
        CancellationToken ct
    );

    void Add(ExpertReport report);

    /// <summary>Cases the expert handed back without fault since the given time (saved ones only).</summary>
    Task<int> CountReturnsAsync(Guid expertUserId, DateTimeOffset since, CancellationToken ct);

    /// <summary>The expert's saved cases of one ReviewCase.EasyPayKind closed since the given time, newest first.</summary>
    Task<IReadOnlyList<Guid>> ListEasyPaidAsync(
        Guid expertUserId,
        string kind,
        DateTimeOffset since,
        CancellationToken ct
    );
}
