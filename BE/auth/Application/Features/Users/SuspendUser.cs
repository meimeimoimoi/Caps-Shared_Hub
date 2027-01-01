using Caps.Auth.Application.Abstractions.Email;
using Caps.Auth.Application.Abstractions.Messaging;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Common;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Auth.Domain;
using Caps.Auth.Domain.Sessions;
using Caps.Auth.Domain.Users;
using Caps.Auth.Domain.Verification;
using Caps.Common.Application;
using Caps.Contracts;

namespace Caps.Auth.Application.Features.Users;

/// <summary>
/// A System Admin locks an account, giving the reason: at once when an authority asked for it (TMĐT law art.
/// 17.2(e)), otherwise announced SuspensionNoticeDays ahead (art. 17.2(g)) and applied by the hourly job.
/// </summary>
public sealed record SuspendUserCommand(
    Guid AdminUserId,
    Guid UserId,
    string? Reason,
    bool Immediate = true
);

/// <summary>
/// Locks the account, ends every session it has and tells the other services, so the lock takes effect at once
/// instead of when the access token expires. An announced lock only emails the owner the date and the reason; the
/// account works as usual until then.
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
    IAccountEmailQueue emailQueue,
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
        if (!command.Immediate)
        {
            user.ScheduleSuspension(command.AdminUserId, command.Reason, now);
            // Other services stop new work at once: hidden from the Marketplace, waiting requests refunded
            accountEvents.StatusChanged(user, UserStatus.LockScheduled);
            emails.Enqueue(
                new AuthEmailRequestedEvent(
                    Guid.NewGuid(),
                    user.Email,
                    VerificationPurpose.LockNotice,
                    options.FrontendUrl.TrimEnd('/') + "/login",
                    user.SuspendScheduledAt!.Value,
                    Reason: user.SuspendedReason
                )
            );
            audit.Record(
                AuditActions.User,
                user.Id,
                AuditActions.UserLockScheduled,
                command.AdminUserId,
                new { reason = user.SuspendedReason, lockAt = user.SuspendScheduledAt }
            );
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return await directory.FindAsync(user.Id, ct) ?? throw AuthErrors.UserNotFound();
        }
        user.Suspend(command.AdminUserId, command.Reason, now);
        await emailQueue.QueueAppealAsync(user, onlyIfMissing: false, ct);
        await sessions.RevokeAllAsync(user, AuthenticationLog.Reasons.AdminSuspended, ct);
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
