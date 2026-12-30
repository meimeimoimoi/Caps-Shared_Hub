using Caps.Auth.Application.Features.Users;
using Caps.Auth.Domain.Users;

namespace Caps.Auth.Application.Abstractions.Persistence;

/// <summary>Persistence for legal revisions and individual receipts.</summary>
public interface ILegalStore
{
    Task ChangeAsync(ChangeLegalStatusCommand command, CancellationToken ct);
    Task<LegalStatusChange[]> ChangesAsync(string kind, CancellationToken ct);
    Task<Dictionary<Guid, string>> UserNamesAsync(Guid[] ids, CancellationToken ct);
    Task<LegalItem[]> LibraryAsync(CancellationToken ct);
    Task<LegalRevision[]> ReadAsync(
        string kind,
        bool history,
        DateTimeOffset now,
        CancellationToken ct
    );
    Task<int> ReceiptCountAsync(DateTimeOffset now, LegalEventsQuery query, CancellationToken ct);
    Task<LegalEvent[]> EventsAsync(
        LegalEventsQuery query,
        DateTimeOffset now,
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
