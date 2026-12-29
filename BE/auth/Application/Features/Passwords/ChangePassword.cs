using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Abstractions.Security;
using Caps.Auth.Application.Common;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Auth.Domain;
using Caps.Auth.Domain.Sessions;
using Caps.Auth.Domain.Verification;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Passwords;

/// <summary>Password change by the signed-in owner, who must give the current password.</summary>
public sealed record ChangePasswordCommand(Guid UserId, string CurrentPassword, string NewPassword);

/// <summary>Changes the password, signs out every other device and starts a new session here.</summary>
public sealed class ChangePasswordHandler(
    IUserRepository users,
    IPasswordHasher hasher,
    IVerificationTokenRepository tokens,
    ISessionIssuer sessions,
    ISessionRevocationStore revocations,
    IUnitOfWork unitOfWork,
    AuthOptions options,
    TimeProvider clock
) : ICommandHandler<ChangePasswordCommand, SessionResult>
{
    public async Task<SessionResult> HandleAsync(
        ChangePasswordCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var user = await users.GetLockedAsync(command.UserId, ct);
        user.EnsureCanSignIn();
        var now = clock.GetUtcNow();
        if (user.IsLockedOut(now))
            throw AuthErrors.CurrentPasswordInvalid();
        // A Google-only account has no current password; it sets one through forgot-password
        if (
            user.PasswordHash is null
            || hasher.Verify(user.PasswordHash, command.CurrentPassword) == PasswordCheck.Failed
        )
        {
            user.RecordFailedLogin(
                options.MaxFailedAttempts,
                TimeSpan.FromMinutes(options.LockoutMinutes),
                now
            );
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            throw AuthErrors.CurrentPasswordInvalid();
        }
        if (command.NewPassword == command.CurrentPassword)
            throw AuthErrors.PasswordUnchanged();
        user.RecordSuccessfulLogin(null);
        user.ChangePassword(hasher.Hash(command.NewPassword), now);
        await tokens.InvalidateUnusedAsync(user.Id, VerificationPurpose.ResetPassword, now, ct);
        // Sign out every other device; the current device gets a new session right below.
        await sessions.RevokeAllAsync(user, AuthenticationLog.Reasons.PasswordChanged, ct);
        var session = await sessions.IssueAsync(user, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        // Published after commit, so other services never see a revocation that was rolled back
        await revocations.RevokeAllAsync(user.Id, user.TokenVersion, ct);
        return session;
    }
}
