using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Users;

/// <summary>Version-specific notice or administrative receipt without document text.</summary>
public sealed record LegalEvent(
    string Kind,
    Guid Id,
    int Version,
    DateTimeOffset EffectiveAt,
    DateTimeOffset? AcceptedAt,
    Guid? UserId,
    string? Language,
    bool Required
);

/// <summary>A personal notification inbox or a restricted page of acceptance history.</summary>
public sealed record LegalEventsQuery(Guid? Recipient, int Page);

/// <summary>Reads notices and receipts from the same immutable source as public pages.</summary>
public sealed class LegalEventsHandler(ILegalStore store, TimeProvider clock)
    : IQueryHandler<LegalEventsQuery, LegalEvent[]>
{
    public Task<LegalEvent[]> HandleAsync(LegalEventsQuery query, CancellationToken ct) =>
        store.EventsAsync(query.Recipient, clock.GetUtcNow(), query.Page, ct);
}
