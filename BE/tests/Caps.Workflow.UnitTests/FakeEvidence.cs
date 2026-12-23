using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.UnitTests;

/// <summary>In-memory case evidence: the versions a test sets, and the openings handlers log.</summary>
internal sealed class FakeEvidence : ICaseEvidenceRepository
{
    public List<DocumentVersion> Versions { get; } = [];
    public List<ReviewStatusHistory> Steps { get; } = [];
    public List<CaseFileOpen> Opens { get; } = [];

    public Task<IReadOnlyList<DocumentVersion>> ListVersionsAsync(
        ReviewCase reviewCase,
        CancellationToken ct
    ) => Task.FromResult<IReadOnlyList<DocumentVersion>>(Versions);

    public Task<IReadOnlyList<ReviewStatusHistory>> ListStepsAsync(
        Guid reviewCaseId,
        CancellationToken ct
    ) => Task.FromResult<IReadOnlyList<ReviewStatusHistory>>(Steps);

    public Task<IReadOnlyList<CaseFileOpen>> ListFileOpensAsync(
        Guid reviewCaseId,
        CancellationToken ct
    ) => Task.FromResult<IReadOnlyList<CaseFileOpen>>(Opens);

    public Task LogFileOpenAsync(CaseFileOpen opened, CancellationToken ct)
    {
        Opens.Add(opened);
        return Task.CompletedTask;
    }

    public List<DraftSave> DraftSaves { get; } = [];

    public Task<IReadOnlyList<DateTimeOffset>> ListDraftSavesAsync(
        Guid reviewCaseId,
        CancellationToken ct
    ) => Task.FromResult<IReadOnlyList<DateTimeOffset>>([.. DraftSaves.Select(x => x.SavedAt)]);

    public void AddDraftSave(DraftSave save) => DraftSaves.Add(save);
}
