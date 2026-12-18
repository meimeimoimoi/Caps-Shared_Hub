using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>The documents asked for each document type and tax year, with every version.</summary>
public interface IReviewChecklistRepository
{
    /// <summary>Checklists by document type, newest year and version first, untracked.</summary>
    Task<IReadOnlyList<ReviewChecklist>> ListAsync(bool publishedOnly, CancellationToken ct);

    /// <summary>The version with this id, tracked and locked until the transaction ends.</summary>
    Task<ReviewChecklist?> FindForUpdateAsync(Guid id, CancellationToken ct);

    /// <summary>The highest version for this type and year, tracked and locked until the transaction ends.</summary>
    Task<ReviewChecklist?> FindLatestForUpdateAsync(
        string? documentType,
        int taxYear,
        CancellationToken ct
    );

    /// <summary>The published version for this type and year, tracked.</summary>
    Task<ReviewChecklist?> FindPublishedAsync(
        string documentType,
        int taxYear,
        CancellationToken ct
    );

    void Add(ReviewChecklist checklist);
}
