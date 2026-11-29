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

/// <summary>A System Admin keeps the lock after reading the owner's explanation, answering them.</summary>
public sealed record KeepLockCommand(Guid AdminUserId, Guid UserId, string? Reply);

/// <summary>Records the answer and who gave it, emails it to the owner and keeps it in the audit trail.</summary>
public sealed class KeepLockHandler(
    IUserRepository users,
    IUserDirectoryReader directory,
    IAuthEmailOutbox emails,
    AuthOptions options,
    IAuditTrail audit,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<KeepLockCommand, ManagedUserResponse>
{
    public async Task<ManagedUserResponse> HandleAsync(
        KeepLockCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var user = await users.LockAsync(command.UserId, ct) ?? throw AuthErrors.UserNotFound();
        var now = clock.GetUtcNow();
        user.KeepLock(command.AdminUserId, command.Reply, now);
        emails.Enqueue(
            new AuthEmailRequestedEvent(
                Guid.NewGuid(),
                user.Email,
                VerificationPurpose.AppealAnswered,
                options.FrontendUrl.TrimEnd('/') + "/",
                now.AddDays(User.AppealDays),
                Reason: user.AppealReply
            )
        );
        audit.Record(
            AuditActions.User,
            user.Id,
            AuditActions.UserLockKept,
            command.AdminUserId,
            new { reply = user.AppealReply }
        );
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await directory.FindAsync(user.Id, ct) ?? throw AuthErrors.UserNotFound();
    }
}
