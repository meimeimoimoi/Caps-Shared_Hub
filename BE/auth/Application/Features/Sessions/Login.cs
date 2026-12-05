using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Abstractions.Security;
using Caps.Auth.Application.Common;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Auth.Domain;
using Caps.Auth.Domain.Users;
using Caps.Common.Application;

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
    IAccountEmailQueue emailQueue
) : ICommandHandler<LoginCommand, SessionResult>
{
    public async Task<SessionResult> HandleAsync(LoginCommand command, CancellationToken ct)
    {
        var id = await users.FindIdByEmailAsync(User.NormalizeEmail(command.Email), ct);
        if (id is null)
        {
            hasher.VerifyAgainstDummy(command.Password);
            throw AuthErrors.InvalidCredentials();
        }
        var now = clock.GetUtcNow();
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var user = await users.GetLockedAsync(id.Value, ct);
        if (user.IsLockedOut(now))
            throw AuthErrors.InvalidCredentials();
        if (user.PasswordHash is null)
        {
            // Google-only account: same timing and error as a wrong password
            hasher.VerifyAgainstDummy(command.Password);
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
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return session;
    }
}
