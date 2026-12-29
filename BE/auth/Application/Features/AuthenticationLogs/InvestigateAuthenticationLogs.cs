using Caps.Auth.Application.Abstractions.Messaging;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Auth.Domain.Users;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.AuthenticationLogs;

/// <summary>One audited consultation per event, including failed logins without an account.</summary>
public sealed record InvestigateAuthenticationLogsCommand(
    Guid InvestigatorId,
    Guid EntryId,
    string? Reason
);

/// <summary>Audits a designated investigator’s access before disclosing a single network origin.</summary>
public sealed class InvestigateAuthenticationLogsHandler(
    IAuthenticationLogRepository logs,
    IAuditTrail audit,
    IUnitOfWork unitOfWork,
    AuthOptions options
) : ICommandHandler<InvestigateAuthenticationLogsCommand, AuthenticationLogInvestigationResponse>
{
    public const string Consulted = "AUTHENTICATION_LOG_INVESTIGATED";

    public async Task<AuthenticationLogInvestigationResponse> HandleAsync(
        InvestigateAuthenticationLogsCommand command,
        CancellationToken ct
    )
    {
        if (!options.AuthenticationLogInvestigators.Contains(command.InvestigatorId))
            throw CommonErrors.Forbidden("Not designated to investigate the authentication log.");
        var reason = AdminActionReason.Require(command.Reason);
        var entry = await logs.FindEntryAsync(command.EntryId, ct);
        audit.Record(
            "AUTHENTICATION_LOG",
            command.EntryId,
            Consulted,
            command.InvestigatorId,
            new { reason, result = entry is null ? "NOT_FOUND" : "SUCCESS" }
        );
        await unitOfWork.SaveChangesAsync(ct);
        if (entry is null)
            throw CommonErrors.NotFound("Authentication event not found.");
        var holds = entry.UserId is Guid userId ? await logs.ListActiveHoldsAsync(userId, ct) : [];
        return new(
            entry.Id,
            entry.IpAddress?.ToString(),
            entry.SourcePort,
            holds.Select(AuthenticationLogHoldResponse.Of).ToArray()
        );
    }
}
