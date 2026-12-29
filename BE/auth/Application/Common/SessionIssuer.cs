using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Abstractions.Security;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Auth.Domain.Sessions;
using Caps.Auth.Domain.Users;

namespace Caps.Auth.Application.Common;

/// <summary>Issues the access token and stores the hashed refresh token in one place for every sign-in path.</summary>
public sealed class SessionIssuer(
    IUserProfileReader profiles,
    IAccessTokenIssuer accessTokens,
    IRefreshTokenRepository refreshTokens,
    ISessionRevocationOutbox revocationOutbox,
    IAuthenticationLog authenticationLog,
    AuthOptions options,
    TimeProvider clock
) : ISessionIssuer
{
    public Task<SessionResult> IssueAsync(
        User user,
        CancellationToken ct,
        Guid? rotatedFrom = null,
        bool isNew = false
    ) => IssueForSessionAsync(user, Guid.NewGuid(), rotatedFrom, isNew, ct);

    public Task<SessionResult> RotateAsync(
        User user,
        Guid predecessor,
        Guid sessionId,
        CancellationToken ct
    ) => IssueForSessionAsync(user, sessionId, predecessor, false, ct);

    private async Task<SessionResult> IssueForSessionAsync(
        User user,
        Guid sessionId,
        Guid? rotatedFrom,
        bool isNew,
        CancellationToken ct
    )
    {
        user.EnsureCanSignIn();
        var now = clock.GetUtcNow();
        var me = await profiles.DescribeAsync(user, ct, isNew);
        var access = accessTokens.Issue(user, me.Roles, me.Permissions, sessionId);
        var raw = OpaqueTokens.NewSecret();
        var expiry = now.AddDays(options.RefreshDays);
        refreshTokens.Add(
            AuthRefreshToken.Issue(
                user.Id,
                OpaqueTokens.Hash(raw),
                now,
                expiry,
                rotatedFrom,
                sessionId
            )
        );
        return new(new(access.Value, access.ExpiresInSeconds, me, isNew), raw, expiry, sessionId);
    }

    public async Task RevokeAllAsync(User user, string reason, CancellationToken ct)
    {
        user.RevokeAllSessions();
        authenticationLog.Record(
            AuthenticationLog.Events.SessionRevoked,
            user.Id,
            reasonCode: reason
        );
        revocationOutbox.RevokeAll(
            user.Id,
            user.TokenVersion,
            clock.GetUtcNow().AddMinutes(options.AccessMinutes + 2)
        );
        await refreshTokens.RevokeAllActiveAsync(user.Id, clock.GetUtcNow(), ct);
    }
}
