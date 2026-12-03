using Caps.Workflow.Application.Common;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.DTOs.Responses;

/// <summary>Whether AI chat and draft generation charge the free quota and credits, and at what cost.</summary>
/// <param name="UpdatedAt">Null while the server setting applies (no admin has saved the switch yet).</param>
public sealed record AiBillingSwitchResponse(
    bool Enabled,
    bool FreeQuotaEnabled,
    int InitialFreeQuota,
    long ChatCreditCost,
    long DraftCreditCost,
    DateTimeOffset? UpdatedAt,
    string? UpdatedBy
)
{
    public static AiBillingSwitchResponse From(
        AiBillingSwitch? stored,
        AiBillingSettings settings
    )
    {
        var values = AiBillingValues.From(stored, settings);
        return new(
            values.Enabled,
            values.FreeQuotaEnabled,
            values.InitialFreeQuota,
            values.ChatCreditCost,
            values.DraftCreditCost,
            stored?.UpdatedAt,
            stored?.UpdatedBy.ToString()
        );
    }
}
