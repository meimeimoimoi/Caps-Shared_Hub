using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Abstractions.Documents;

/// <summary>Port for removing a user's document.</summary>
public interface IDocumentDeletion
{
    /// <summary>True when any review case, open or closed, was requested on the document.</summary>
    Task<bool> HasReviewCaseAsync(Guid documentId, CancellationToken ct);

    /// <summary>Marks the tracked document for removal; its versions and input snapshots go with it.</summary>
    void Remove(Document document);
}
