namespace Caps.Auth.Application.Abstractions.Persistence;

/// <summary>Persists revocation requests in the transaction that ends a session.</summary>
public interface ISessionRevocationOutbox
{
    void RevokeAll(Guid userId, int tokenVersion, DateTimeOffset expiresAt);
    void RevokeToken(Guid userId, string tokenId, DateTimeOffset expiresAt);
}
