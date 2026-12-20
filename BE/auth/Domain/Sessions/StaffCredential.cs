namespace Caps.Auth.Domain.Sessions;

/// <summary>A passkey public credential registered to a staff account.</summary>
public sealed class StaffCredential
{
    private StaffCredential() { }

    public string Id { get; private set; } = "";
    public Guid UserId { get; private set; }
    public byte[] PublicKey { get; private set; } = [];
    public long SignatureCount { get; private set; }
    public DateTimeOffset RegisteredAt { get; private set; }
    public DateTimeOffset? RevokedAt { get; private set; }

    /// <summary>Stores a verified public credential and its authenticator counter.</summary>
    public static StaffCredential Register(
        byte[] id,
        Guid userId,
        byte[] publicKey,
        uint counter,
        DateTimeOffset now
    ) =>
        new()
        {
            Id = Convert.ToHexString(id),
            UserId = userId,
            PublicKey = publicKey,
            SignatureCount = counter,
            RegisteredAt = now,
        };

    /// <summary>Advances the counter after library validation.</summary>
    public void Observe(uint counter) => SignatureCount = Math.Max(SignatureCount, counter);

    /// <summary>Preserves the registration record while preventing further use.</summary>
    public void Revoke(DateTimeOffset now) => RevokedAt ??= now;
}
