using Caps.Auth.Application.Abstractions.Messaging;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Abstractions.Security;
using Caps.Auth.Application.Common;
using Caps.Auth.Domain;
using Caps.Auth.Domain.Sessions;
using Caps.Auth.Domain.Users;
using Caps.Auth.Domain.Verification;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Passwords;

/// <summary>The emailed reset token and the new password.</summary>
public sealed record ResetPasswordCommand(string Token, string Password);

/// <summary>Sets the new password, lifts any lockout and signs out every session.</summary>
public sealed class ResetPasswordHandler(
    IVerificationTokenRedeemer redeemer,
    IUserRepository users,
    IAccountEventOutbox events,
    IVerificationTokenRepository tokens,
    IPasswordHasher hasher,
    ISessionIssuer sessions,
    ISessionRevocationStore revocations,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<ResetPasswordCommand>
{
    public async Task HandleAsync(ResetPasswordCommand command, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var (user, token) = await redeemer.FindUsableAsync(
            command.Token,
            VerificationPurpose.ResetPassword,
            ct
        );
        user.EnsureCanSignIn();
        // Same rule as change-password; the link stays usable so the user can pick another password
        if (
            user.PasswordHash is not null
            && hasher.Verify(user.PasswordHash, command.Password) != PasswordCheck.Failed
        )
        {
            throw AuthErrors.PasswordUnchanged();
        }
        var now = clock.GetUtcNow();
        user.ResetPassword(hasher.Hash(command.Password), now);
        if (
            user.IsPendingVerification
            && (
                await users.HasRoleAsync(user.Id, RoleCodes.AuthorReviewer, ct)
                || await users.HasRoleAsync(user.Id, RoleCodes.KnowledgeAdmin, ct)
            )
        )
        {
            user.VerifyEmail(now);
            events.StatusChanged(user);
        }
        token.MarkUsed(now);
        // Anyone holding an old session or another reset link is signed out
        await sessions.RevokeAllAsync(user, AuthenticationLog.Reasons.PasswordReset, ct);
        await tokens.InvalidateUnusedAsync(user.Id, VerificationPurpose.ResetPassword, now, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        await revocations.RevokeAllAsync(user.Id, user.TokenVersion, ct);
    }
}
