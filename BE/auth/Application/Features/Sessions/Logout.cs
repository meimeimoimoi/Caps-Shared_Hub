using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Common;
using Caps.Auth.Domain.Sessions;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Sessions;

/// <summary>Signs this device out; the refresh token comes from its cookie.</summary>
/// <param name="TokenId">The jti of the access token used for this request, revoked everywhere until it expires.</param>
public sealed record LogoutCommand(
    Guid UserId,
    string? RefreshToken,
    string? TokenId,
    DateTimeOffset? TokenExpiresAt,
    bool RevokeStaffSessions = false
);

/// <summary>Signs this device out; a previously rotated refresh token triggers account-wide revocation.</summary>
public sealed class LogoutHandler(
    IUserRepository users,
    IRefreshTokenRepository refreshTokens,
    ISessionIssuer sessions,
    ISessionRevocationOutbox outbox,
    ISessionRevocationStore revocations,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IAuthenticationLog authenticationLog
) : ICommandHandler<LogoutCommand>
{
    public async Task HandleAsync(LogoutCommand command, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var user = await users.GetLockedAsync(command.UserId, ct);
        var now = clock.GetUtcNow();
        var current = string.IsNullOrEmpty(command.RefreshToken)
            ? null
            : await refreshTokens.FindForUserAsync(
                OpaqueTokens.Hash(command.RefreshToken),
                command.UserId,
                ct
            );
        var revokeAll =
            command.RevokeStaffSessions
            || (
                current?.IsExpired(now) == false
                && await refreshTokens.HasSuccessorAsync(current.Id, ct)
            );
        if (revokeAll)
        {
            // A copied token may already have a live successor on another client.
            await sessions.RevokeAllAsync(
                user,
                command.RevokeStaffSessions
                    ? AuthenticationLog.Reasons.SignedOutEverywhere
                    : AuthenticationLog.Reasons.RefreshTokenReused,
                ct
            );
        }
        else
        {
            current?.Revoke(now);
        }
        authenticationLog.Record(
            AuthenticationLog.Events.Logout,
            user.Id,
            sessionReference: current?.SessionId
        );
        var revokeAccess =
            !string.IsNullOrEmpty(command.TokenId)
            && command.TokenExpiresAt is { } expiry
            && expiry > now;
        if (revokeAccess)
            outbox.RevokeToken(command.UserId, command.TokenId!, command.TokenExpiresAt!.Value);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        if (revokeAll)
            await revocations.RevokeAllAsync(user.Id, user.TokenVersion, ct);
        if (revokeAccess)
            await revocations.RevokeTokenAsync(command.TokenId!, command.TokenExpiresAt!.Value, ct);
    }
}
