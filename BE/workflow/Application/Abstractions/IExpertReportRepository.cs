using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>Client reports about experts; a case has at most one.</summary>
public interface IExpertReportRepository
{
    /// <summary>The case's report, tracked so closing it is saved.</summary>
    Task<ExpertReport?> FindByCaseAsync(Guid reviewCaseId, CancellationToken ct);

    /// <summary>Open reports newest first, or closed ones most recently closed first; untracked, at most 200.</summary>
    Task<IReadOnlyList<ExpertReport>> ListAsync(bool open, CancellationToken ct);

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
