using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.AuthenticationLogs;

/// <summary>The System Admin's view of the authentication log; every filter is optional.</summary>
public sealed record ListAuthenticationLogsQuery(
    Guid? UserId,
    string? EventType,
    DateTimeOffset? From,
    DateTimeOffset? To,
    int Page,
    int PageSize,
    string? Search = null,
    bool OldestFirst = false,
    string? SortBy = null
);

/// <summary>Returns masked addresses only; ports, session references and trace ids stay hidden.</summary>
public sealed class ListAuthenticationLogsHandler(IAuthenticationLogRepository logs)
    : IQueryHandler<ListAuthenticationLogsQuery, AuthenticationLogPageResponse>
{
    public async Task<AuthenticationLogPageResponse> HandleAsync(
        ListAuthenticationLogsQuery query,
        CancellationToken ct
    )
    {
        var eventType = string.IsNullOrWhiteSpace(query.EventType)
            ? null
            : query.EventType.Trim().ToUpperInvariant();
        var (items, total) = await logs.ListAsync(
            query.UserId,
            eventType,
            query.From,
            query.To,
            query.Page,
            query.PageSize,
            query.Search,
            ct,
            query.OldestFirst,
            query.SortBy
        );
        return new(
            items.Select(AuthenticationLogEntryResponse.Masked).ToArray(),
            query.Page,
            query.PageSize,
            total
        );
    }
}
