using Caps.Auth.Application.Abstractions.Messaging;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.AuthenticationLogs;

/// <summary>A designated investigator lifts a hold once its ground is gone.</summary>
public sealed record ReleaseAuthenticationLogHoldCommand(Guid InvestigatorId, Guid HoldId);

/// <summary>
/// Releasing the last hold of an account lets the next erasure run remove its entries that are past 12 months.
/// </summary>
public sealed class ReleaseAuthenticationLogHoldHandler(
    IAuthenticationLogRepository logs,
    IAuditTrail audit,
    IUnitOfWork unitOfWork,
    AuthOptions options,
    TimeProvider clock
) : ICommandHandler<ReleaseAuthenticationLogHoldCommand, AuthenticationLogHoldResponse>
{
    public async Task<AuthenticationLogHoldResponse> HandleAsync(
        ReleaseAuthenticationLogHoldCommand command,
        CancellationToken ct
    )
    {
        if (!options.AuthenticationLogInvestigators.Contains(command.InvestigatorId))
            throw CommonErrors.Forbidden("Not designated to investigate the authentication log.");
        var hold =
            await logs.FindHoldAsync(command.HoldId, ct)
            ?? throw CommonErrors.NotFound("Hold not found.");
        if (hold.IsActive)
        {
            hold.Release(command.InvestigatorId, clock.GetUtcNow());
            audit.Record(
                "USER",
                hold.UserId,
                "AUTHENTICATION_LOG_HOLD_RELEASED",
                command.InvestigatorId,
                new { holdId = hold.Id }
            );
            await unitOfWork.SaveChangesAsync(ct);
        }
        return AuthenticationLogHoldResponse.Of(hold);
    }
}
