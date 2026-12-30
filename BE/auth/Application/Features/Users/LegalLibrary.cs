using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Users;

/// <summary>Lists the administrative document library.</summary>
public sealed record LegalLibraryQuery;

/// <summary>Document metadata and any publication destination.</summary>
public sealed record LegalItem(
    string Kind,
    Guid Id,
    int Version,
    DateTimeOffset CreatedAt,
    DateTimeOffset? PublishedAt,
    DateTimeOffset? EffectiveAt,
    string Title,
    string? AppliedTo,
    string Status
);

/// <summary>Lists the latest revision, effective publication and scheduled publications.</summary>
public sealed class LegalLibraryHandler(ILegalStore store)
    : IQueryHandler<LegalLibraryQuery, LegalItem[]>
{
    public Task<LegalItem[]> HandleAsync(LegalLibraryQuery query, CancellationToken ct) =>
        store.LibraryAsync(ct);
}
