using Caps.Expert.Domain.Applications;

namespace Caps.Expert.Application.Abstractions;

/// <summary>EV-01 identity image references and deletion receipts of an application (never the bytes).</summary>
public interface IIdentityDocumentRepository
{
    /// <summary>Every image of the application, kept and erased, oldest first.</summary>
    Task<IReadOnlyList<IdentityDocument>> ListAsync(Guid applicationId, CancellationToken ct);

    /// <summary>The same list, tracked for changes inside a transaction.</summary>
    Task<IReadOnlyList<IdentityDocument>> ListTrackedAsync(
        Guid applicationId,
        CancellationToken ct
    );

    Task<IdentityDocument?> FindAsync(Guid documentId, Guid applicationId, CancellationToken ct);
    Task<bool> IsHeldAsync(Guid documentId, CancellationToken ct);
    void Add(IdentityDocument document);
}
