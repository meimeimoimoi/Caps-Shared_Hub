using System.Security.Cryptography;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Abstractions.Security;
using Caps.Auth.Application.Common;
using Caps.Auth.Domain;
using Caps.Auth.Domain.Sessions;
using Caps.Common.Application;

namespace Caps.Auth.Application.Features.Passwords;

/// <summary>A synthetic account holder supplies a freshly generated tracking capability and current password.</summary>
public sealed record RequestLocalClosureCommand(
    Guid Subject,
    string Password,
    Guid TrackingKey,
    bool Confirm
);

/// <summary>Authorizes and records a local closure without deleting wallets or protected evidence.</summary>
public sealed class RequestLocalClosureHandler(
    IEnumerable<ILocalClosureJournal> journals,
    IUserRepository users,
    IPasswordHasher hasher,
    ISessionIssuer sessions,
    ISessionRevocationStore revocations,
    IUnitOfWork unitOfWork,
    AuthOptions options,
    TimeProvider clock,
    IRealtimeNotifier? realtime = null
) : ICommandHandler<RequestLocalClosureCommand, ClosureProgress>
{
    public async Task<ClosureProgress> HandleAsync(
        RequestLocalClosureCommand command,
        CancellationToken ct
    )
    {
        var journal = journals.SingleOrDefault() ?? throw CommonErrors.NotFound();
        if (
            !journal.Allowed(command.Subject)
            || !command.Confirm
            || command.TrackingKey == Guid.Empty
        )
        {
            throw CommonErrors.Forbidden();
        }
        var digest = SHA256.HashData(command.TrackingKey.ToByteArray());
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var user = await users.GetLockedAsync(command.Subject, ct);
        AccountGuards.EnsureActive(user);
        var now = clock.GetUtcNow();
        if (
            !user.Email.EndsWith(".invalid", StringComparison.OrdinalIgnoreCase)
            || user.IsLockedOut(now)
            || user.PasswordHash == null
        )
        {
            throw CommonErrors.Forbidden();
        }
        if (hasher.Verify(user.PasswordHash, command.Password) == PasswordCheck.Failed)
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
        var progress = await journal.StartAsync(user.Id, digest, now, ct);
        await sessions.RevokeAllAsync(user, AuthenticationLog.Reasons.AccountClosed, ct);
        user.BeginClosure(now);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        await revocations.RevokeAllAsync(user.Id, user.TokenVersion, ct);
        if (realtime != null)
        {
            await realtime.ChangedAsync(
                "accounts.closure",
                [],
                [Permission.UserManage, Permission.AccountClosureApprove],
                CancellationToken.None
            );
        }
        return progress;
    }
}
