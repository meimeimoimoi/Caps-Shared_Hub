using System.Text.Json;
using Caps.Auth.Application.Abstractions.Messaging;
using Caps.Auth.Domain.Users;
using Caps.Auth.Infrastructure.Persistence;
using Caps.Common.Domain;
using Caps.Contracts;

namespace Caps.Auth.Infrastructure.Messaging;

/// <summary>Writes account events to the outbox in the caller's transaction.</summary>
public sealed class AccountEventOutboxWriter(AuthDbContext db, TimeProvider clock)
    : IAccountEventOutbox
{
    public void StatusChanged(User user, string? status = null)
    {
        var now = clock.GetUtcNow();
        var message = new AccountStatusChangedEvent(
            UuidV7.NewGuid(),
            user.Id,
            status ?? user.Status,
            now,
            user.Email,
            user.SuspendedReason,
            user.SuspendedBy
        );
        db.AccountEventOutbox.Add(
            new AccountEventOutbox
            {
                Id = message.Id,
                MessageType = nameof(AccountStatusChangedEvent),
                Payload = JsonSerializer.Serialize(message),
                CreatedAt = now,
            }
        );
    }

    public void Appealed(User user)
    {
        var message = new AccountAppealedEvent(
            UuidV7.NewGuid(),
            user.Id,
            user.Email,
            user.SuspendedReason,
            user.AppealText!,
            user.AppealedAt!.Value
        );
        db.AccountEventOutbox.Add(
            new AccountEventOutbox
            {
                Id = message.Id,
                MessageType = nameof(AccountAppealedEvent),
                Payload = JsonSerializer.Serialize(message),
                CreatedAt = message.OccurredAt,
            }
        );
    }

    public void StaffRecoveryNotice(
        User user,
        bool approved,
        bool rejected = false,
        User? requester = null,
        string? role = null,
        string? reason = null
    )
    {
        var message = new StaffPasskeyRecoveryNoticeEvent(
            UuidV7.NewGuid(),
            user.Id,
            user.Email,
            approved,
            clock.GetUtcNow(),
            rejected,
            requester?.FullName,
            requester?.Email,
            role,
            reason
        );
        db.AccountEventOutbox.Add(
            new AccountEventOutbox
            {
                Id = message.Id,
                MessageType = nameof(StaffPasskeyRecoveryNoticeEvent),
                Payload = JsonSerializer.Serialize(message),
                CreatedAt = message.OccurredAt,
            }
        );
    }
}
