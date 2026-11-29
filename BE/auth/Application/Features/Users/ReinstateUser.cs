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

/// <summary>A System Admin unlocks a suspended account, giving the reason.</summary>
public sealed record ReinstateUserCommand(Guid AdminUserId, Guid UserId, string? Reason);

/// <summary>Returns the account to its status before the lock and tells the other services; the user signs in again.</summary>
public sealed class ReinstateUserHandler(
    IUserRepository users,
    IUserDirectoryReader directory,
    IAccountEventOutbox accountEvents,
    IAuditTrail audit,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IAuthEmailOutbox emails,
    AuthOptions options
) : ICommandHandler<ReinstateUserCommand, ManagedUserResponse>
{
    public async Task<ManagedUserResponse> HandleAsync(
        ReinstateUserCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var user = await users.LockAsync(command.UserId, ct) ?? throw AuthErrors.UserNotFound();
        var now = clock.GetUtcNow();
        user.Reinstate(command.Reason, now);
        emails.Enqueue(
            new AuthEmailRequestedEvent(
                Guid.NewGuid(),
                user.Email,
                VerificationPurpose.AccountReinstated,
                options.FrontendUrl.TrimEnd('/') + "/login",
                now.AddDays(User.AppealDays),
                Reason: command.Reason?.Trim()
            )
        );
        accountEvents.StatusChanged(user);
        audit.Record(
            AuditActions.User,
            user.Id,
            AuditActions.UserUnlocked,
            command.AdminUserId,
            new { status = user.Status, reason = command.Reason?.Trim() }
        );
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await directory.FindAsync(user.Id, ct) ?? throw AuthErrors.UserNotFound();
    }
}
