namespace Caps.Workflow.Domain.Workspace;

/// <summary>
/// The platform-wide switch for paid AI. On: AI chat and draft generation use the free quota, then wallet
/// credits. Off: they are free. A single row; until an admin sets it, the AiBilling:Enabled setting applies.
/// </summary>
public sealed class AiBillingSwitch
{
    public const int SingletonId = 1;

    private AiBillingSwitch() { }

    public int Id { get; } = SingletonId;
    public bool Enabled { get; private set; }
    public bool FreeQuotaEnabled { get; private set; }
    public int InitialFreeQuota { get; private set; }
    public long ChatCreditCost { get; private set; }
    public long DraftCreditCost { get; private set; }

    /// <summary>The admin who last flipped it.</summary>
    public Guid UpdatedBy { get; private set; }
    public DateTimeOffset UpdatedAt { get; private set; }

    public static AiBillingSwitch Create(
        bool enabled,
        Guid adminUserId,
        DateTimeOffset now,
        bool freeQuotaEnabled = false,
        int initialFreeQuota = 10,
        long chatCreditCost = 1_000,
        long draftCreditCost = 2_000
    ) =>
        new()
        {
            Enabled = enabled,
            FreeQuotaEnabled = freeQuotaEnabled,
            InitialFreeQuota = Math.Max(0, initialFreeQuota),
            ChatCreditCost = Math.Max(0, chatCreditCost),
            DraftCreditCost = Math.Max(0, draftCreditCost),
            UpdatedBy = adminUserId,
            UpdatedAt = now,
        };

    public void Set(
        bool enabled,
        bool freeQuotaEnabled,
        int initialFreeQuota,
        long chatCreditCost,
        long draftCreditCost,
        Guid adminUserId,
        DateTimeOffset now
    )
    {
        Enabled = enabled;
        FreeQuotaEnabled = freeQuotaEnabled;
        InitialFreeQuota = Math.Max(0, initialFreeQuota);
        ChatCreditCost = Math.Max(0, chatCreditCost);
        DraftCreditCost = Math.Max(0, draftCreditCost);
        UpdatedBy = adminUserId;
        UpdatedAt = now;
    }
}
