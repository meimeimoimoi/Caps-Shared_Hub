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
)
{
    public string? UserName { get; init; }
}

/// <summary>A personal notification inbox or a restricted page of acceptance history.</summary>
public sealed record LegalEventsQuery(
    Guid? Recipient,
    int Page,
    string? Kind = null,
    int PageSize = 30,
    string? Search = null,
    DateTimeOffset? From = null,
    DateTimeOffset? Until = null,
    int? Version = null
);

/// <summary>A page of acceptance records and the total matching count.</summary>
public sealed record LegalEventPage(LegalEvent[] Items, int Total);

/// <summary>Reads notices and receipts from the same immutable source as public pages.</summary>
public sealed class LegalEventsHandler(ILegalStore store, TimeProvider clock)
    : IQueryHandler<LegalEventsQuery, LegalEventPage>
{
    public async Task<LegalEventPage> HandleAsync(LegalEventsQuery query, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var rows = await store.EventsAsync(query, now, ct);
        if (query.Recipient.HasValue)
            return new(rows, rows.Length);
        var total = await store.ReceiptCountAsync(now, query, ct);
        if (rows.Length == 0)
            return new(rows, total);

        var ids = rows.Select(x => x.UserId).OfType<Guid>().Distinct().ToArray();
        var names = await store.UserNamesAsync(ids, ct);
        var items = rows.Select(x =>
                x with
                {
                    UserName = x.UserId is Guid id ? names.GetValueOrDefault(id) : null,
                }
            )
            .ToArray();
        return new(items, total);
    }
}
