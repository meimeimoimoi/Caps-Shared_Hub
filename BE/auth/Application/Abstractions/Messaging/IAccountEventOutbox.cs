using Caps.Auth.Domain.Users;

namespace Caps.Auth.Application.Abstractions.Messaging;

/// <summary>Stores account status changes in the same transaction; a background publisher sends them later.</summary>
public interface IAccountEventOutbox
{
    /// <summary>Queues the user's current status, or the given one, as an AccountStatusChangedEvent.</summary>
    void StatusChanged(User user, string? status = null);

    /// <summary>Queues the owner's appeal of their suspension as an AccountAppealedEvent.</summary>
    void Appealed(User user);

    /// <summary>Queues a recovery notice for the affected account without including the recovery code.</summary>
    void StaffRecoveryNotice(
        User user,
        bool approved,
        bool rejected = false,
        User? requester = null,
        string? role = null,
        string? reason = null
    );
}
