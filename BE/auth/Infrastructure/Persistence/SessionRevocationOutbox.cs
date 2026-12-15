using Caps.Common.Domain;

namespace Caps.Auth.Infrastructure.Persistence;

/// <summary>A durable request to publish a revocation to Redis before its affected JWTs expire.</summary>
public sealed class SessionRevocationOutbox
{
    public Guid Id { get; set; } = UuidV7.NewGuid();
    public Guid UserId { get; set; }
    public int? TokenVersion { get; set; }
    public string? TokenId { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? DeliveredAt { get; set; }
}
