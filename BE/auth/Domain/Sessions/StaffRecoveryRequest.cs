namespace Caps.Auth.Domain.Sessions;

/// <summary>A request never authorizes enrollment. Approval issues a separate, short-lived grant.</summary>
public sealed class StaffRecoveryRequest
{
    private StaffRecoveryRequest() { }

    public Guid Id { get; private set; }
    public Guid UserId { get; private set; }
    public string Reason { get; private set; } = default!;
    public DateTimeOffset RequestedAt { get; private set; }
    public Guid? ReviewedBy { get; private set; }
    public DateTimeOffset? ReviewedAt { get; private set; }
    public bool? Approved { get; private set; }

    public static StaffRecoveryRequest Submit(Guid userId, string reason, DateTimeOffset now)
    {
        if (userId == Guid.Empty || reason is not ("LOST" or "REPLACED" or "UNAVAILABLE"))
            throw new ArgumentException("Invalid recovery request.");
        return new()
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Reason = reason,
            RequestedAt = now,
        };
    }

    public void Review(Guid actor, bool approved, DateTimeOffset now)
    {
        if (actor == UserId || actor == Guid.Empty || ReviewedAt != null)
            throw new InvalidOperationException("Invalid recovery decision.");
        Approved = approved;
        ReviewedAt = now;
        ReviewedBy = actor;
    }
}
