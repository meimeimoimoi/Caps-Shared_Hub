using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Domain.Users;
using Caps.Common.Application;
using Caps.Common.Domain;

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
    string? AuthorName,
    Guid? PreviousId,
    Guid? AppendixTo,
    string? Reason,
    bool RequireAcceptance,
    Guid? SourceViId,
    Guid? SourceEnId,
    LegalCopy Copy,
    string Status,
    Guid? LastChangeId,
    LegalChangeView[] Changes
);

/// <summary>Describes a status transition for the administrative audit trail.</summary>
public sealed record LegalChangeView(
    string Action,
    string Reason,
    DateTimeOffset ChangedAt,
    string? ActorName
);

/// <summary>Visible revisions and optional acceptance of the current one.</summary>
public sealed record LegalResult(
    LegalVersion[] Versions,
    Guid? CurrentId,
    DateTimeOffset? AcceptedAt,
    LegalVersion[]? DraftHistory = null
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
        LegalStatusChange[] changes = query.History ? await store.ChangesAsync(query.Kind, ct) : [];
        var authors =
            query.History && rows.Length > 0
                ? await store.UserNamesAsync(
                    rows.Select(x => x.AuthorId)
                        .Concat(changes.Select(c => c.ActorId))
                        .Distinct()
                        .ToArray(),
                    ct
                )
                : null;
        var head = rows.FirstOrDefault(x => x.EffectiveAt <= now && !x.WithdrawnEarly);
        if (!query.History && query.ArchiveVersion == null && head?.Restriction != null)
        {
            throw new AppException(
                ErrorType.Conflict,
                "LEGAL_INACTIVE",
                "Publication unavailable."
            );
        }
        var current = head?.Restriction == null ? head?.Id : null;
        var receipt =
            current is Guid id && query.UserId is Guid user
                ? await store.ReceiptAsync(id, user, ct)
                : null;
        var revisions = rows.Select(x => new LegalVersion(
                x.Id,
                x.Version,
                x.CreatedAt,
                x.PublishedAt,
                x.EffectiveAt,
                x.FeeChange,
                query.History ? x.AuthorId : null,
                authors?.GetValueOrDefault(x.AuthorId),
                query.History ? x.PreviousId : null,
                x.AppendixTo,
                query.History ? x.Reason : null,
                x.RequireAcceptance,
                query.History ? x.SourceViId : null,
                query.History ? x.SourceEnId : null,
                System.Text.Json.JsonSerializer.Deserialize<LegalCopy>(x.Content)!,
                x.Status(now, head != null && x.Version < head.Version),
                query.History ? x.LastChangeId : null,
                changes
                    .Where(c => c.RevisionId == x.Id)
                    .Select(c => new LegalChangeView(
                        c.Action,
                        c.Reason,
                        c.ChangedAt,
                        authors?.GetValueOrDefault(c.ActorId)
                    ))
                    .ToArray()
            ))
            .ToArray();
        var versions = revisions.DistinctBy(x => x.Version).ToArray();
        return new(
            versions,
            current,
            receipt?.AcceptedAt,
            query.History
                ? revisions.ExceptBy(versions.Select(x => x.Id), x => x.Id).ToArray()
                : null
        );
    }
}
