using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>What proves how a case went: its locked versions, its steps and who opened which file.</summary>
public interface ICaseEvidenceRepository
{
    /// <summary>The version sent for review, then each delivery in order, untracked.</summary>
    Task<IReadOnlyList<DocumentVersion>> ListVersionsAsync(
        ReviewCase reviewCase,
        CancellationToken ct
    );

    /// <summary>Every status change of the case, oldest first, untracked.</summary>
    Task<IReadOnlyList<ReviewStatusHistory>> ListStepsAsync(
        Guid reviewCaseId,
        CancellationToken ct
    );

    /// <summary>File openings, newest first, untracked.</summary>
    Task<IReadOnlyList<CaseFileOpen>> ListFileOpensAsync(Guid reviewCaseId, CancellationToken ct);

    /// <summary>Records that a party opened a file; saved at once.</summary>
    Task LogFileOpenAsync(CaseFileOpen opened, CancellationToken ct);

    /// <summary>When the expert pressed "Lưu nháp", oldest first.</summary>
    Task<IReadOnlyList<DateTimeOffset>> ListDraftSavesAsync(
        Guid reviewCaseId,
        CancellationToken ct
    );

    /// <summary>Tracks a "Lưu nháp" press; saved with the unit of work.</summary>
    void AddDraftSave(DraftSave save);
}
