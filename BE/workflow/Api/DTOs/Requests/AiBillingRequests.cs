using System.ComponentModel.DataAnnotations;
using Caps.Workflow.Application.Features.AiBilling;

namespace Caps.Workflow.Api.DTOs.Requests;

/// <summary>Turns paid AI on or off and sets the free quota and credit costs.</summary>
/// <param name="Enabled">True: AI chat and drafting use the free quota, then credits. False: free for everyone.</param>
/// <param name="FreeQuotaEnabled">True: each user gets initial free chat answers before credits are charged.</param>
/// <param name="InitialFreeQuota">Free AI chat answers granted per user when the free quota is enabled.</param>
/// <param name="ChatCreditCost">Credits charged per answered AI chat message.</param>
/// <param name="DraftCreditCost">Credits charged per successful AI draft generation.</param>
public sealed record SetAiBillingSwitchRequest(
    [Required] bool? Enabled,
    [Required] bool? FreeQuotaEnabled,
    [Required, Range(0, 100_000)] int? InitialFreeQuota,
    [Required, Range(0, 100_000_000)] long? ChatCreditCost,
    [Required, Range(0, 100_000_000)] long? DraftCreditCost
)
{
    public SetAiBillingSwitchCommand ToCommand(Guid adminUserId) =>
        new(
            adminUserId,
            Enabled!.Value,
            FreeQuotaEnabled!.Value,
            InitialFreeQuota!.Value,
            ChatCreditCost!.Value,
            DraftCreditCost!.Value
        );
}
