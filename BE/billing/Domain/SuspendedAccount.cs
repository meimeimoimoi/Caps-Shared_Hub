namespace Caps.Billing.Domain;

/// <summary>An account a System Admin locked: every payout created while it stays locked is held for review.</summary>
public sealed class SuspendedAccount
{
    private SuspendedAccount() { }

    public Guid UserId { get; private set; }
    public string? Reason { get; private set; }
    public Guid SuspendedBy { get; private set; }
    public DateTimeOffset SuspendedAt { get; private set; }

    /// <summary>When the lock was lifted; the row stays, so an event delivered again cannot lock it back.</summary>
    public DateTimeOffset? LiftedAt { get; private set; }

    public string HoldReason =>
        string.IsNullOrWhiteSpace(Reason)
            ? "Tài khoản chuyên gia bị khóa"
            : $"Tài khoản bị khóa: {Reason.Trim()}";

    public static SuspendedAccount Of(
        Guid userId,
        string? reason,
        Guid suspendedBy,
        DateTimeOffset at
    ) =>
        new()
        {
            UserId = userId,
            Reason = reason,
            SuspendedBy = suspendedBy,
            SuspendedAt = at,
        };
}
