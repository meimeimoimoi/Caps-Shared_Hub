using Caps.Auth.Application.Abstractions.Messaging;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Auth.Domain.Sessions;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.AuthenticationLogs;

/// <summary>A designated investigator keeps one account's authentication log past 12 months.</summary>
public sealed record PlaceAuthenticationLogHoldCommand(
    Guid InvestigatorId,
    Guid UserId,
    string? Reason
);

/// <summary>Records the hold and its reason in the audit trail; the erasure job skips the account meanwhile.</summary>
public sealed class PlaceAuthenticationLogHoldHandler(
    IAuthenticationLogRepository logs,
    IAuditTrail audit,
    IUnitOfWork unitOfWork,
    AuthOptions options,
    TimeProvider clock
) : ICommandHandler<PlaceAuthenticationLogHoldCommand, AuthenticationLogHoldResponse>
{
    public async Task<AuthenticationLogHoldResponse> HandleAsync(
        PlaceAuthenticationLogHoldCommand command,
        CancellationToken ct
    )
    {
        if (!options.AuthenticationLogInvestigators.Contains(command.InvestigatorId))
            throw CommonErrors.Forbidden("Not designated to investigate the authentication log.");
        var hold = AuthenticationLogHold.Place(
            command.UserId,
            command.Reason,
            command.InvestigatorId,
            clock.GetUtcNow()
        );
        logs.AddHold(hold);
        audit.Record(
            "USER",
            command.UserId,
            "AUTHENTICATION_LOG_HELD",
            command.InvestigatorId,
            new { holdId = hold.Id, reason = hold.Reason }
        );
        await unitOfWork.SaveChangesAsync(ct);
        return AuthenticationLogHoldResponse.Of(hold);
    }
}
