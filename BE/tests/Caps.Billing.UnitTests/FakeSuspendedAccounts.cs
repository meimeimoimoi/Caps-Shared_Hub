using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.Common;
using Caps.Billing.Domain;

namespace Caps.Billing.UnitTests;

/// <summary>Locked accounts in memory, with the store's rule: an event not newer than the stored one is ignored.</summary>
internal sealed class FakeSuspendedAccounts : ISuspendedAccounts, IBillingUserLock
{
    private readonly Dictionary<Guid, (SuspendedAccount Account, bool Lifted)> rows = [];

    public SuspendedPayouts Payouts => new(this, this);

    public Task SaveAsync(SuspendedAccount account, CancellationToken ct)
    {
        if (
            !rows.TryGetValue(account.UserId, out var row)
            || row.Account.SuspendedAt < account.SuspendedAt
        )
        {
            rows[account.UserId] = (account, false);
        }
        return Task.CompletedTask;
    }

    public Task LiftAsync(Guid userId, DateTimeOffset at, CancellationToken ct)
    {
        if (rows.TryGetValue(userId, out var row) && row.Account.SuspendedAt < at)
            rows[userId] = (row.Account, true);
        return Task.CompletedTask;
    }

    public Task<SuspendedAccount?> FindAsync(Guid userId, CancellationToken ct) =>
        Task.FromResult(rows.TryGetValue(userId, out var row) && !row.Lifted ? row.Account : null);

    public Task AcquireAsync(Guid userId, CancellationToken ct) => Task.CompletedTask;
}
