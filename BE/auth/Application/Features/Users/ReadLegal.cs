using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Domain.Users;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Users;

/// <summary>Selects public documents, personal status or administrative history.</summary>
public sealed record ReadLegalQuery(
    string Kind,
    bool History,
    Guid? UserId,
    int? ArchiveVersion = null
);

/// <summary>One version with localized content and publication dates.</summary>
public sealed record LegalVersion(
    Guid Id,
    int Version,
    DateTimeOffset CreatedAt,
    DateTimeOffset? PublishedAt,
    DateTimeOffset? EffectiveAt,
    bool FeeChange,
    Guid? AuthorId,
    Guid? PreviousId,
    Guid? AppendixTo,
    string? Reason,
    bool RequireAcceptance,
    Guid? SourceViId,
    Guid? SourceEnId,
    LegalCopy Copy
);

/// <summary>Visible revisions and optional acceptance of the current one.</summary>
public sealed record LegalResult(
    LegalVersion[] Versions,
    Guid? CurrentId,
    DateTimeOffset? AcceptedAt
);

/// <summary>Selects the effective revision and limits author identifiers to history.</summary>
public sealed class ReadLegalHandler(ILegalStore store, TimeProvider clock)
    : IQueryHandler<ReadLegalQuery, LegalResult>
{
    public async Task<LegalResult> HandleAsync(ReadLegalQuery query, CancellationToken ct)
    {
        LegalRevision.ValidateKind(query.Kind);
        var now = clock.GetUtcNow();
        var rows = await store.ReadAsync(
            query.Kind,
            query.History || query.ArchiveVersion != null,
            now,
            ct
        );
        if (query.ArchiveVersion is int archive)
        {
            rows = rows.Where(x =>
                    x.Version == archive && x.EffectiveAt <= now && x.PublishedAt <= now
                )
                .ToArray();
        }
        var current = rows.FirstOrDefault(x => x.EffectiveAt <= now)?.Id;
        var receipt =
            current is Guid id && query.UserId is Guid user
                ? await store.ReceiptAsync(id, user, ct)
                : null;
        return new(
            rows.Select(x => new LegalVersion(
                    x.Id,
                    x.Version,
                    x.CreatedAt,
                    x.PublishedAt,
                    x.EffectiveAt,
                    x.FeeChange,
                    query.History ? x.AuthorId : null,
                    query.History ? x.PreviousId : null,
                    x.AppendixTo,
                    query.History ? x.Reason : null,
                    x.RequireAcceptance,
                    query.History ? x.SourceViId : null,
                    query.History ? x.SourceEnId : null,
                    System.Text.Json.JsonSerializer.Deserialize<LegalCopy>(x.Content)!
                ))
                .ToArray(),
            current,
            receipt?.AcceptedAt
        );
    }
}
