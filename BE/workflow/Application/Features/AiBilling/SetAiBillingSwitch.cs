using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Features.AiBilling;

/// <summary>An admin turns paid AI on or off and sets the free quota and credit costs.</summary>
public sealed record SetAiBillingSwitchCommand(
    Guid AdminUserId,
    bool Enabled,
    bool FreeQuotaEnabled,
    int InitialFreeQuota,
    long ChatCreditCost,
    long DraftCreditCost
);

/// <summary>
/// Saves the switch; it applies to the next AI request, with no restart. Requests already running keep the
/// mode they started with.
/// </summary>
public sealed class SetAiBillingSwitchHandler(
    IAiBillingSwitchRepository switches,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<SetAiBillingSwitchCommand, AiBillingSwitchResponse>
{
    public async Task<AiBillingSwitchResponse> HandleAsync(
        SetAiBillingSwitchCommand command,
        CancellationToken ct
    )
    {
        var now = clock.GetUtcNow();
        var stored = await switches.FindAsync(ct);
        if (stored is null)
        {
            stored = AiBillingSwitch.Create(
                command.Enabled,
                command.AdminUserId,
                now,
                command.FreeQuotaEnabled,
                command.InitialFreeQuota,
                command.ChatCreditCost,
                command.DraftCreditCost
            );
            switches.Add(stored);
        }
        else
        {
            stored.Set(
                command.Enabled,
                command.FreeQuotaEnabled,
                command.InitialFreeQuota,
                command.ChatCreditCost,
                command.DraftCreditCost,
                command.AdminUserId,
                now
            );
        }
        // shortcut: two admins setting it for the very first time at once fail one save; a retry updates the row
        await unitOfWork.SaveChangesAsync(ct);
        return new(
            stored.Enabled,
            stored.FreeQuotaEnabled,
            stored.InitialFreeQuota,
            stored.ChatCreditCost,
            stored.DraftCreditCost,
            stored.UpdatedAt,
            stored.UpdatedBy.ToString()
        );
    }
}
