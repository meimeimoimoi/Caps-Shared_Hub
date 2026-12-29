using Caps.Auth.Application.Abstractions.Messaging;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Abstractions.Security;
using Caps.Auth.Application.Common;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Auth.Domain;
using Caps.Auth.Domain.Sessions;
using Caps.Auth.Domain.Users;
using Caps.Common.Application;
using Caps.Common.Domain;

namespace Caps.Auth.Application.Features.Sessions;

/// <summary>Sign-in with the ID token returned by Google Identity Services on the SPA.</summary>
public sealed record GoogleLoginCommand(string IdToken);

/// <summary>
/// Signs in with Google: finds the account by Google id, then by verified email (linking it),
/// and otherwise creates an active account without a password.
/// </summary>
public sealed class GoogleLoginHandler(
    IGoogleIdTokenValidator google,
    IUserRepository users,
    ISessionIssuer sessions,
    IAccountEventOutbox accountEvents,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IAccountEmailQueue emailQueue,
    ISessionRevocationStore revocations,
    IAuthenticationLog authenticationLog
) : ICommandHandler<GoogleLoginCommand, SessionResult>
{
    public async Task<SessionResult> HandleAsync(GoogleLoginCommand command, CancellationToken ct)
    {
        Guid? userId = null;
        try
        {
            return await SignInAsync(command, id => userId = id, ct);
        }
        catch (AppException error)
        {
            // The failed request rolls back, so this entry is saved on its own
            await authenticationLog.RecordFailedLoginAsync(
                userId,
                AuthenticationLog.Methods.Google,
                error.Code,
                ct
            );
            throw;
        }
    }

    /// <summary>The sign-in itself.</summary>
    /// <param name="command">The Google ID token.</param>
    /// <param name="seen">Told the existing account once it is found, so a failure can name it.</param>
    /// <param name="ct">Cancellation.</param>
    private async Task<SessionResult> SignInAsync(
        GoogleLoginCommand command,
        Action<Guid> seen,
        CancellationToken ct
    )
    {
        var identity = await google.ValidateAsync(command.IdToken, ct);
        // Linking by email is only safe when Google vouches for the address
        if (!identity.EmailVerified)
            throw AuthErrors.GoogleEmailUnverified();
        var id =
            await users.FindIdByGoogleSubjectAsync(identity.Subject, ct)
            ?? await users.FindIdByEmailAsync(User.NormalizeEmail(identity.Email), ct);
        if (id is null)
            return await RegisterAsync(identity, ct);

        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var user = await users.GetLockedAsync(id.Value, ct);
        seen(user.Id);
        // Google has proved the owner, so the lock can be told like a right password
        if (user.IsSuspended)
        {
            await emailQueue.QueueAppealAsync(user, onlyIfMissing: true, ct);
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            throw AuthErrors.AccountSuspended();
        }
        var wasPending = user.IsPendingVerification;
        user.LinkGoogle(identity.Subject, clock.GetUtcNow());
        var activated = wasPending && !user.IsPendingVerification;
        if (activated)
        {
            // Sessions created before email ownership was proved cannot inherit active access.
            await sessions.RevokeAllAsync(user, AuthenticationLog.Reasons.AccountActivated, ct);
            accountEvents.StatusChanged(user);
        }
        var session = await sessions.IssueAsync(user, ct);
        authenticationLog.Record(
            AuthenticationLog.Events.LoginSucceeded,
            user.Id,
            AuthenticationLog.Methods.Google,
            session.SessionId
        );
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        // Publish only committed revocations; the new session uses the incremented token version.
        if (activated)
            await revocations.RevokeAllAsync(user.Id, user.TokenVersion, ct);
        return session;
    }

    private async Task<SessionResult> RegisterAsync(GoogleIdentity identity, CancellationToken ct)
    {
        var user = User.RegisterWithGoogle(
            identity.Email,
            identity.Name,
            identity.Subject,
            clock.GetUtcNow()
        );
        await users.AddAsync(user, RoleCodes.User, ct);
        accountEvents.StatusChanged(user);
        var session = await sessions.IssueAsync(user, ct, isNew: true);
        authenticationLog.Record(
            AuthenticationLog.Events.LoginSucceeded,
            user.Id,
            AuthenticationLog.Methods.Google,
            session.SessionId
        );
        try
        {
            await unitOfWork.SaveChangesAsync(ct);
        }
        catch (UniqueConstraintException)
        {
            // Lost a race with a concurrent sign-up for the same email or Google account
            throw AuthErrors.EmailExists();
        }
        return session;
    }
}
