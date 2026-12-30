using Caps.Auth.Application.Features.Users;
using Caps.Auth.Domain.Users;

namespace Caps.Auth.Application.Abstractions.Persistence;

/// <summary>Persistence for legal revisions and individual receipts.</summary>
public interface ILegalStore
{
    Task<LegalItem[]> LibraryAsync(CancellationToken ct);
    Task<LegalRevision[]> ReadAsync(
        string kind,
        bool history,
        DateTimeOffset now,
        CancellationToken ct
    );
    Task<LegalEvent[]> EventsAsync(
        Guid? recipient,
        DateTimeOffset now,
        int page,
        CancellationToken ct
    );
    Task<LegalSource?> SourceAsync(
        string kind,
        Guid revision,
        string language,
        CancellationToken ct
    );
    Task AppendAsync(
        LegalRevision revision,
        LegalSource? vi,
        LegalSource? en,
        CancellationToken ct
    );
    Task<LegalAcceptance?> ReceiptAsync(Guid id, Guid user, CancellationToken ct);
    Task AcceptAsync(LegalAcceptance acceptance, CancellationToken ct);
}
