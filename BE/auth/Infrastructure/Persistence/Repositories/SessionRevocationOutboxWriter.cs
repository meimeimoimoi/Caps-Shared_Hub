using Caps.Auth.Application.Abstractions.Persistence;

namespace Caps.Auth.Infrastructure.Persistence.Repositories;

/// <summary>Records revocations without contacting Redis or committing the caller's transaction.</summary>
public sealed class SessionRevocationOutboxWriter(AuthDbContext db, TimeProvider clock)
    : ISessionRevocationOutbox
{
    public void RevokeAll(Guid userId, int tokenVersion, DateTimeOffset expiresAt) =>
        db.SessionRevocations.Add(
            new()
            {
                UserId = userId,
                TokenVersion = tokenVersion,
                ExpiresAt = expiresAt,
                CreatedAt = clock.GetUtcNow(),
            }
        );

    public void RevokeToken(Guid userId, string tokenId, DateTimeOffset expiresAt) =>
        db.SessionRevocations.Add(
            new()
            {
                UserId = userId,
                TokenId = tokenId,
                ExpiresAt = expiresAt.AddMinutes(2),
                CreatedAt = clock.GetUtcNow(),
            }
        );
}
