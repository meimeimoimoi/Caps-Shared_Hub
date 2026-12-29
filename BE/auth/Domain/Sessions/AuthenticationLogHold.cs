using Caps.Auth.Domain.Users;
using Caps.Common.Domain;

namespace Caps.Auth.Domain.Sessions;

/// <summary>
/// Stops the 12-month erasure of one account's authentication log while an investigation, dispute or legal
/// request needs it. Erasure resumes once the last hold on the account is released.
/// </summary>
public sealed class AuthenticationLogHold
{
    private AuthenticationLogHold() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid UserId { get; private set; }
    public string Reason { get; private set; } = default!;
    public Guid PlacedBy { get; private set; }
    public DateTimeOffset PlacedAt { get; private set; }
    public Guid? ReleasedBy { get; private set; }
    public DateTimeOffset? ReleasedAt { get; private set; }
    public bool IsActive => ReleasedAt == null;

    /// <summary>Places a hold; the reason must be at least <see cref="AdminActionReason.MinLength"/> characters.</summary>
    public static AuthenticationLogHold Place(
        Guid userId,
        string? reason,
        Guid placedBy,
        DateTimeOffset now
    ) =>
        new()
        {
            UserId = userId,
            Reason = AdminActionReason.Require(reason),
            PlacedBy = placedBy,
            PlacedAt = now,
        };

    /// <summary>Keeps the first release if called again.</summary>
    public void Release(Guid releasedBy, DateTimeOffset now)
    {
        if (!IsActive)
            return;
        ReleasedBy = releasedBy;
        ReleasedAt = now;
    }
}
