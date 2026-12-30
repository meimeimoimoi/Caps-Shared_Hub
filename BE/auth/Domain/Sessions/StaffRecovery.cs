namespace Caps.Auth.Domain.Sessions;

/// <summary>Single-use authorization for a replacement staff passkey.</summary>
public sealed class StaffRecovery
{
    private StaffRecovery() { }

    public Guid Id { get; private set; }
    public Guid UserId { get; private set; }
    public Guid FirstAdmin { get; private set; }
    public Guid? SecondAdmin { get; private set; }
    public DateTimeOffset ExpiresAt { get; private set; }
    public DateTimeOffset? UsedAt { get; private set; }
    public string? CodeHash { get; private set; }

    public string? Method { get; private set; }
    public const string Staff = "STAFF";
    public const string Backup = "BACKUP";
    public const string Local = "LOCAL";

    public static StaffRecovery Request(Guid user, Guid admin, DateTimeOffset now)
    {
        if (user == admin || admin == Guid.Empty || user == Guid.Empty)
            throw new ArgumentException("An independent administrator is required.");
        return new()
        {
            Id = Guid.NewGuid(),
            UserId = user,
            FirstAdmin = admin,
            Method = Staff,
            ExpiresAt = now.AddMinutes(15),
        };
    }

    public static StaffRecovery Issue(Guid admin, string hash, DateTimeOffset now)
    {
        if (admin == Guid.Empty || hash.Length != 64 || !hash.All(char.IsAsciiHexDigit))
            throw new ArgumentException("Invalid backup credential.");
        return new()
        {
            Id = Guid.NewGuid(),
            UserId = admin,
            FirstAdmin = admin,
            Method = Backup,
            CodeHash = hash,
            ExpiresAt = now.AddYears(1),
        };
    }

    public bool CanUse(bool systemAdmin, DateTimeOffset now) =>
        UsedAt is null
        && ExpiresAt > now
        && SecondAdmin is null
        && (
            systemAdmin
                ? Method is Backup or Local && FirstAdmin == UserId && CodeHash != null
                : Method == Staff && FirstAdmin != UserId && CodeHash == null
        );

    /// <summary>Marks the approved recovery as consumed.</summary>
    public void Consume(DateTimeOffset now)
    {
        UsedAt = now;
        CodeHash = null;
    }
}
