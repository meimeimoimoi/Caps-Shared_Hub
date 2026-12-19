using Caps.Billing.Application.Abstractions;
using Caps.Billing.Domain;
using Microsoft.EntityFrameworkCore;

namespace Caps.Billing.Infrastructure.Persistence;

/// <summary>EF Core store for locked accounts; events may arrive twice or out of order, so writes compare times.</summary>
public sealed class SuspendedAccounts(BillingDbContext db) : ISuspendedAccounts
{
    public Task SaveAsync(SuspendedAccount account, CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync(
            $"""
            INSERT INTO billing.suspended_account (user_id, reason, suspended_by, suspended_at)
            VALUES ({account.UserId}, {account.Reason}, {account.SuspendedBy}, {account.SuspendedAt})
            ON CONFLICT (user_id) DO UPDATE
            SET reason = EXCLUDED.reason, suspended_by = EXCLUDED.suspended_by,
                suspended_at = EXCLUDED.suspended_at, lifted_at = NULL
            WHERE suspended_account.suspended_at < EXCLUDED.suspended_at
            """,
            ct
        );

    public Task LiftAsync(Guid userId, DateTimeOffset at, CancellationToken ct) =>
        db
            .SuspendedAccounts.Where(x => x.UserId == userId && x.SuspendedAt < at)
            .ExecuteUpdateAsync(x => x.SetProperty(a => a.LiftedAt, at), ct);

    public Task<SuspendedAccount?> FindAsync(Guid userId, CancellationToken ct) =>
        db
            .SuspendedAccounts.AsNoTracking()
            .SingleOrDefaultAsync(x => x.UserId == userId && x.LiftedAt == null, ct);
}
