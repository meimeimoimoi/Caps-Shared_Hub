using Caps.Billing.Domain;

namespace Caps.Billing.Application.Abstractions;

/// <summary>Billing's own copy of which accounts are locked, kept from auth's status events.</summary>
public interface ISuspendedAccounts
{
    /// <summary>Saves the lock at once; an event not newer than the one stored changes nothing.</summary>
    Task SaveAsync(SuspendedAccount account, CancellationToken ct);

    /// <summary>Marks the lock lifted, unless the account was locked again after <paramref name="at"/>.</summary>
    Task LiftAsync(Guid userId, DateTimeOffset at, CancellationToken ct);

    /// <summary>The lock in force; null when the account is not locked.</summary>
    Task<SuspendedAccount?> FindAsync(Guid userId, CancellationToken ct);
}
