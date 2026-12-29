using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Common;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Auth.Domain;
using Caps.Auth.Domain.Sessions;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Sessions;

/// <summary>The refresh token from the HttpOnly cookie.</summary>
public sealed record RefreshSessionCommand(string RefreshToken);

/// <summary>Rotates the refresh token; reuse of a rotated token revokes every session of the account.</summary>
public sealed class RefreshSessionHandler(
    IUserRepository users,
    IRefreshTokenRepository refreshTokens,
    ISessionIssuer sessions,
    ISessionRevocationStore revocations,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<RefreshSessionCommand, SessionResult>
{
    public async Task<SessionResult> HandleAsync(
        RefreshSessionCommand command,
        CancellationToken ct
    )
    {
        var found =
            await refreshTokens.FindByHashAsync(OpaqueTokens.Hash(command.RefreshToken), ct)
            ?? throw AuthErrors.InvalidCredentials();
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var user = await users.GetLockedAsync(found.UserId, ct);
        user.EnsureCanSignIn();
        var current = await refreshTokens.GetAsync(found.Id, ct);
        var now = clock.GetUtcNow();
        // An expired secret has no authority, including authority to revoke newer sessions.
        if (current.IsExpired(now))
            throw AuthErrors.InvalidCredentials();
        if (current.IsRevoked)
        {
            // A rotated token being reused => likely stolen: revoke every refresh session.
            // A token revoked by sign-out/password change/reset is only rejected, so an old device
            // refreshing on its own does not kick out the user's new session.
            if (await refreshTokens.HasSuccessorAsync(current.Id, ct))
            {
                await sessions.RevokeAllAsync(
                    user,
                    AuthenticationLog.Reasons.RefreshTokenReused,
                    ct
                );
                await unitOfWork.SaveChangesAsync(ct);
                await tx.CommitAsync(ct);
                await revocations.RevokeAllAsync(user.Id, user.TokenVersion, ct);
            }
            throw AuthErrors.InvalidCredentials();
        }
        current.Revoke(now);
        var session = await sessions.RotateAsync(
            user,
            current.Id,
            current.SessionId ?? current.Id,
            ct
        );
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return session;
    }
}
