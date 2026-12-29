using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Common;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.AuthenticationLogs;

/// <summary>The signed-in account's own sign-in history (Account settings, Security).</summary>
public sealed record GetMyLoginHistoryQuery(Guid UserId);

/// <summary>The last 30 days, at most 100 rows, with masked addresses and no port, session or internal reason.</summary>
public sealed class GetMyLoginHistoryHandler(IAuthenticationLogRepository logs, TimeProvider clock)
    : IQueryHandler<GetMyLoginHistoryQuery, IReadOnlyList<LoginHistoryEntryResponse>>
{
    public static readonly TimeSpan Window = TimeSpan.FromDays(30);
    public const int Limit = 100;

    public async Task<IReadOnlyList<LoginHistoryEntryResponse>> HandleAsync(
        GetMyLoginHistoryQuery query,
        CancellationToken ct
    )
    {
        var since = clock.GetUtcNow() - Window;
        var rows = await logs.ListForUserAsync(query.UserId, since, Limit, ct);
        return rows.Select(x => new LoginHistoryEntryResponse(
                x.OccurredAt,
                x.EventType,
                x.Result,
                x.AuthMethod,
                IpMask.Mask(x.IpAddress)
            ))
            .ToArray();
    }
}
