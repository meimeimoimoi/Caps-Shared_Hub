namespace Caps.Auth.Domain.Sessions;

/// <summary>Two-person authorization for one short-lived staff re-enrollment.</summary>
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

    /// <summary>Records a recovery decision pending a second administrator.</summary>
    public static StaffRecovery Request(Guid user, Guid admin, DateTimeOffset now) =>
        new()
        {
            Id = Guid.NewGuid(),
            UserId = user,
            FirstAdmin = admin,
            ExpiresAt = now.AddMinutes(15),
        };

    /// <summary>Approves recovery only when the second administrator is independent.</summary>
    public bool Approve(Guid admin, string codeHash, DateTimeOffset now)
    {
        if (admin == UserId || admin == FirstAdmin || SecondAdmin is not null || ExpiresAt <= now)
        {
            return false;
        }
        SecondAdmin = admin;
        CodeHash = codeHash;
        return true;
    }

    /// <summary>Marks the approved recovery as consumed.</summary>
    public void Consume(DateTimeOffset now)
    {
        UsedAt = now;
        CodeHash = null;
    }
}
