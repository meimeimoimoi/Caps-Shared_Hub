using System.Collections.Concurrent;
using System.Security.Claims;
using Caps.Common.Application;

namespace Caps.Notification.Features.Realtime;

/// <summary>Checks current session validity before any connection receives private realtime metadata.</summary>
public sealed class NotificationConnections(
    TimeProvider clock,
    ISessionRevocationStore? revocations = null
)
{
    private sealed record Connection(
        string Id,
        Guid UserId,
        int Version,
        string TokenId,
        DateTimeOffset ExpiresAt,
        HashSet<string> Permissions,
        Action Abort
    );

    private readonly ConcurrentDictionary<string, Connection> connections = new();

    public bool Add(string id, ClaimsPrincipal? principal, Action abort)
    {
        if (
            principal?.Identity?.IsAuthenticated != true
            || !Guid.TryParse(principal.FindFirstValue("sub"), out var userId)
            || !int.TryParse(principal.FindFirstValue("token_version"), out var version)
            || !long.TryParse(principal.FindFirstValue("exp"), out var expiry)
            || principal.FindFirstValue("jti") is not { Length: > 0 } tokenId
            || expiry < DateTimeOffset.MinValue.ToUnixTimeSeconds()
            || expiry > DateTimeOffset.MaxValue.ToUnixTimeSeconds()
        )
        {
            return false;
        }
        connections[id] = new(
            id,
            userId,
            version,
            tokenId,
            DateTimeOffset.FromUnixTimeSeconds(expiry),
            principal.FindAll("permission").Select(c => c.Value).ToHashSet(StringComparer.Ordinal),
            abort
        );
        return true;
    }

    public void Remove(string id) => connections.TryRemove(id, out _);

    public async Task<IReadOnlyList<string>> AuthorizedAsync(
        IEnumerable<Guid> userIds,
        IEnumerable<string> permissions,
        CancellationToken ct,
        bool publicAnnouncement = false
    )
    {
        var users = userIds.ToHashSet();
        var grants = permissions.ToHashSet(StringComparer.Ordinal);
        var authorized = new List<string>();
        foreach (
            var session in connections.Values.Where(s =>
                publicAnnouncement || users.Contains(s.UserId) || s.Permissions.Overlaps(grants)
            )
        )
        {
            // Unknown revocation state fails closed: metadata must not leak during an outage.
            if (
                session.ExpiresAt <= clock.GetUtcNow()
                || revocations == null
                || await revocations.IsRevokedAsync(
                    session.UserId,
                    session.Version,
                    session.TokenId,
                    ct
                ) != false
            )
            {
                Remove(session.Id);
                session.Abort();
                continue;
            }
            authorized.Add(session.Id);
        }
        return authorized;
    }
}
