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

/// <summary>Email and password sign-in.</summary>
public sealed record LoginCommand(string Email, string Password);

/// <summary>Signs in, counting wrong passwords towards a lockout without revealing which part was wrong.</summary>
public sealed class LoginHandler(
    IUserRepository users,
    IPasswordHasher hasher,
    ISessionIssuer sessions,
    IUnitOfWork unitOfWork,
    AuthOptions options,
    TimeProvider clock,
    IAccountEmailQueue emailQueue,
    IAuthenticationLog authenticationLog
) : ICommandHandler<LoginCommand, SessionResult>
{
    public async Task<SessionResult> HandleAsync(LoginCommand command, CancellationToken ct)
    {
        Guid? userId = null;
        string? reason = null;
        try
        {
            return await SignInAsync(
                command,
                (id, why) =>
                {
                    userId = id;
                    reason = why;
                },
                ct
            );
        }
        catch (AppException error)
        {
            // The failed request rolls back, so this entry is saved on its own; the client still gets the generic error
            await authenticationLog.RecordFailedLoginAsync(
                userId,
                AuthenticationLog.Methods.Password,
                reason ?? error.Code,
                ct
            );
            throw;
        }
    }

    /// <summary>The sign-in itself.</summary>
    /// <param name="command">Email and password.</param>
    /// <param name="failing">Told the account (if any) and the internal reason just before a failure is thrown.</param>
    /// <param name="ct">Cancellation.</param>
    private async Task<SessionResult> SignInAsync(
        LoginCommand command,
        Action<Guid?, string?> failing,
        CancellationToken ct
    )
    {
        var id = await users.FindIdByEmailAsync(User.NormalizeEmail(command.Email), ct);
        if (id is null)
        {
            hasher.VerifyAgainstDummy(command.Password);
            failing(null, AuthenticationLog.Reasons.UnknownAccount);
            throw AuthErrors.InvalidCredentials();
        }
        var now = clock.GetUtcNow();
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var user = await users.GetLockedAsync(id.Value, ct);
        failing(user.Id, null);
        if (user.IsLockedOut(now))
        {
            failing(user.Id, AuthenticationLog.Reasons.LockedOut);
            throw AuthErrors.InvalidCredentials();
        }
        if (user.PasswordHash is null)
        {
            // Google-only account: same timing and error as a wrong password
            hasher.VerifyAgainstDummy(command.Password);
            failing(user.Id, AuthenticationLog.Reasons.NoPassword);
            throw AuthErrors.InvalidCredentials();
        }
        var result = hasher.Verify(user.PasswordHash, command.Password);
        if (result == PasswordCheck.Failed)
        {
            user.RecordFailedLogin(
                options.MaxFailedAttempts,
                TimeSpan.FromMinutes(options.LockoutMinutes),
                now
            );
            // Keep the failed attempt even though the request fails
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            failing(user.Id, AuthenticationLog.Reasons.WrongPassword);
            throw AuthErrors.InvalidCredentials();
        }
        // Like Google and Meta: only the right password learns of the lock (a wrong one gets the generic error above)
        if (user.IsSuspended)
        {
            await emailQueue.QueueAppealAsync(user, onlyIfMissing: true, ct);
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            throw AuthErrors.AccountSuspended();
        }
        user.RecordSuccessfulLogin(
            result == PasswordCheck.SuccessRehashNeeded ? hasher.Hash(command.Password) : null
        );
        var session = await sessions.IssueAsync(user, ct);
        authenticationLog.Record(
            AuthenticationLog.Events.LoginSucceeded,
            user.Id,
            AuthenticationLog.Methods.Password,
            session.SessionId
        );
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return session;
    }
}
