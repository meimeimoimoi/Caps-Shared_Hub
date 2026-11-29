using Caps.Auth.Application.Abstractions.Email;
using Caps.Auth.Application.Abstractions.Messaging;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Common;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Auth.Domain;
using Caps.Auth.Domain.Users;
using Caps.Auth.Domain.Verification;
using Caps.Common.Application;
using Caps.Contracts;

namespace Caps.Auth.Application.Features.Users;

/// <summary>A System Admin locks an account, giving the reason.</summary>
public sealed record SuspendUserCommand(Guid AdminUserId, Guid UserId, string? Reason);

/// <summary>
/// Locks the account, ends every session it has and tells the other services, so the lock takes effect at once
/// instead of when the access token expires.
/// </summary>
public sealed class SuspendUserHandler(
    IUserRepository users,
    IUserDirectoryReader directory,
    ISessionIssuer sessions,
    ISessionRevocationStore revocations,
    IAccountEventOutbox accountEvents,
    IAuditTrail audit,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IVerificationTokenRepository tokens,
    IAuthEmailOutbox emails,
    AuthOptions options
) : ICommandHandler<SuspendUserCommand, ManagedUserResponse>
{
    public async Task<ManagedUserResponse> HandleAsync(
        SuspendUserCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var user = await users.LockAsync(command.UserId, ct) ?? throw AuthErrors.UserNotFound();
        var now = clock.GetUtcNow();
        user.Suspend(command.AdminUserId, command.Reason, now);
        // A one-time link lets the locked-out owner explain without signing in
        await tokens.InvalidateUnusedAsync(user.Id, VerificationPurpose.Appeal, now, ct);
        var raw = OpaqueTokens.NewSecret();
        var expires = now.AddDays(User.AppealDays);
        tokens.Add(
            VerificationToken.Create(
                user.Id,
                VerificationPurpose.Appeal,
                OpaqueTokens.Hash(raw),
                now,
                expires
            )
        );
        emails.Enqueue(
            new AuthEmailRequestedEvent(
                Guid.NewGuid(),
                user.Email,
                VerificationPurpose.Appeal,
                options.FrontendUrl.TrimEnd('/') + "/appeal#token=" + raw,
                expires,
                Reason: user.SuspendedReason
            )
        );
        await sessions.RevokeAllAsync(user, ct);
        accountEvents.StatusChanged(user);
        audit.Record(
            AuditActions.User,
            user.Id,
            AuditActions.UserLocked,
            command.AdminUserId,
            new { reason = command.Reason?.Trim() }
        );
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        // Published after commit, so other services never see a revocation that was rolled back
        await revocations.RevokeAllAsync(user.Id, user.TokenVersion, ct);
        return await directory.FindAsync(user.Id, ct) ?? throw AuthErrors.UserNotFound();
    }
}
