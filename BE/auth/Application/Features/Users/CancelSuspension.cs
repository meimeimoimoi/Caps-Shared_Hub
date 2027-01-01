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

/// <summary>A System Admin takes back a lock they announced, before it takes effect.</summary>
public sealed record CancelSuspensionCommand(Guid AdminUserId, Guid UserId);

/// <summary>
/// Clears the announced lock, tells the other services the account takes new work again and emails the owner,
/// who was told of the lock by email too.
/// </summary>
public sealed class CancelSuspensionHandler(
    IUserRepository users,
    IUserDirectoryReader directory,
    IAccountEventOutbox accountEvents,
    IAuditTrail audit,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IAuthEmailOutbox emails,
    AuthOptions options
) : ICommandHandler<CancelSuspensionCommand, ManagedUserResponse>
{
    public async Task<ManagedUserResponse> HandleAsync(
        CancelSuspensionCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var user = await users.LockAsync(command.UserId, ct) ?? throw AuthErrors.UserNotFound();
        var now = clock.GetUtcNow();
        user.CancelScheduledSuspension(now);
        accountEvents.StatusChanged(user);
        emails.Enqueue(
            new AuthEmailRequestedEvent(
                Guid.NewGuid(),
                user.Email,
                VerificationPurpose.LockCancelled,
                options.FrontendUrl.TrimEnd('/') + "/login",
                now.AddDays(User.AppealDays)
            )
        );
        audit.Record(
            AuditActions.User,
            user.Id,
            AuditActions.UserLockCancelled,
            command.AdminUserId,
            new { }
        );
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await directory.FindAsync(user.Id, ct) ?? throw AuthErrors.UserNotFound();
    }
}
