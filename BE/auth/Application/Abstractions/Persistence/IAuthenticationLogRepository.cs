using Caps.Auth.Domain.Sessions;

namespace Caps.Auth.Application.Abstractions.Persistence;

/// <summary>Reads the authentication log and keeps its holds.</summary>
public interface IAuthenticationLogRepository
{
    Task<AuthenticationLog?> FindEntryAsync(Guid entryId, CancellationToken ct);

    /// <summary>One page, newest first; since is inclusive, until exclusive.</summary>
    Task<(IReadOnlyList<AuthenticationLog> Items, int Total)> ListAsync(
        Guid? userId,
        string? eventType,
        DateTimeOffset? since,
        DateTimeOffset? until,
        int page,
        int pageSize,
        string? search,
        CancellationToken ct,
        bool oldestFirst = false,
        string? sortBy = null
    );

    /// <summary>The account's own entries since the given time, newest first.</summary>
    Task<IReadOnlyList<AuthenticationLog>> ListForUserAsync(
        Guid userId,
        DateTimeOffset since,
        int limit,
        CancellationToken ct
    );

    Task<IReadOnlyList<AuthenticationLogHold>> ListActiveHoldsAsync(
        Guid userId,
        CancellationToken ct
    );

    /// <summary>The hold, tracked for an update.</summary>
    Task<AuthenticationLogHold?> FindHoldAsync(Guid holdId, CancellationToken ct);

    void AddHold(AuthenticationLogHold hold);
}
