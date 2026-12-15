using Caps.Auth.Infrastructure.Persistence;
using Caps.Common.Application;

namespace Caps.Auth.Infrastructure.Security;

/// <summary>Acknowledges a revocation only after Redis confirms it, or its JWT lifetime has elapsed.</summary>
public sealed class SessionRevocationDispatcher(ISessionRevocationStore store, TimeProvider clock)
{
    public async Task<bool> DeliverAsync(SessionRevocationOutbox entry, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        if (entry.ExpiresAt <= now)
            return true;
        if (entry.TokenVersion is { } version)
        {
            await store.RevokeAllAsync(entry.UserId, version, ct);
            return await store.IsRevokedAsync(entry.UserId, version - 1, null, ct) == true;
        }
        if (string.IsNullOrEmpty(entry.TokenId))
            throw new InvalidOperationException("Revocation has neither a version nor a token id.");
        await store.RevokeTokenAsync(entry.TokenId, entry.ExpiresAt, ct);
        return await store.IsRevokedAsync(entry.UserId, int.MaxValue, entry.TokenId, ct) == true;
    }
}
