using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Common;

/// <summary>Effective paid-AI values: the stored admin switch, or appsettings until an admin saves once.</summary>
public sealed record AiBillingValues(
    bool Enabled,
    bool FreeQuotaEnabled,
    int InitialFreeQuota,
    long ChatCreditCost,
    long DraftCreditCost
)
{
    public static AiBillingValues From(AiBillingSwitch? stored, AiBillingSettings settings) =>
        stored is null
            ? new(
                settings.Enabled,
                settings.FreeQuotaEnabled,
                settings.InitialFreeQuota,
                settings.ChatCreditCost,
                settings.DraftCreditCost
            )
            : new(
                stored.Enabled,
                stored.FreeQuotaEnabled,
                stored.InitialFreeQuota,
                stored.ChatCreditCost,
                stored.DraftCreditCost
            );
}
