using Caps.Auth.Application.DTOs.Responses;
using Caps.Auth.Domain.Users;

namespace Caps.Auth.Application.Common;

/// <summary>Starts sessions (access token + refresh token) and revokes all of an account's sessions.</summary>
public interface ISessionIssuer
{
    /// <summary>Issues an access token plus a new refresh token (added to the unit of work, not saved).</summary>
    Task<SessionResult> IssueAsync(
        User user,
        CancellationToken ct,
        Guid? rotatedFrom = null,
        bool isNew = false
    );

    /// <summary>Issues the next token pair with the same browser session identifier.</summary>
    Task<SessionResult> RotateAsync(
        User user,
        Guid predecessor,
        Guid sessionId,
        CancellationToken ct
    ) => IssueAsync(user, ct, rotatedFrom: predecessor);

    /// <summary>
    /// Signs out every device: bumps the token version, revokes all refresh tokens and logs SESSION_REVOKED.
    /// </summary>
    /// <param name="reason">An AuthenticationLog.Reasons code saying why.</param>
    Task RevokeAllAsync(User user, string reason, CancellationToken ct);
}
