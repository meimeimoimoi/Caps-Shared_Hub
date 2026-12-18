using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>Stores dispute evidence previews, original grants and durable access decisions.</summary>
public interface IDisputeFileRepository
{
    Task<DisputeFileAccess?> FindAsync(Guid disputeId, Guid fileId, CancellationToken ct);
    Task<DisputeFileAccess[]> ListAsync(Guid disputeId, CancellationToken ct);
    void Add(DisputeFileAccess access);
    void Record(DisputeFileEvent entry);
    void RecordAccess(
        Guid caseId,
        DisputeFileEvent entry,
        string? previewRevision = null,
        Guid? accessId = null
    );

    Task<string?> FindPublishedImageAsync(Guid disputeId, Guid fileId, CancellationToken ct) =>
        Task.FromResult<string?>(null);
}
