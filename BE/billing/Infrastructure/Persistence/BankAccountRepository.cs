using Caps.Billing.Application.Abstractions;
using Caps.Billing.Domain;
using Microsoft.EntityFrameworkCore;

namespace Caps.Billing.Infrastructure.Persistence;

/// <summary>EF Core store for bank accounts (soft-deleted rows stay for payout history).</summary>
public sealed class BankAccountRepository(BillingDbContext db) : IBankAccountRepository
{
    public async Task<IReadOnlyList<BankAccount>> ListAsync(Guid userId, CancellationToken ct) =>
        await db
            .BankAccounts.AsNoTracking()
            .Where(x => x.UserId == userId && x.DeletedAt == null)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<BankAccount>> ListForUpdateAsync(
        Guid userId,
        CancellationToken ct
    ) =>
        await db.BankAccounts.Where(x => x.UserId == userId && x.DeletedAt == null).ToListAsync(ct);

    public void Add(BankAccount account) => db.BankAccounts.Add(account);

    public Task<BankAccount?> FindAsync(Guid id, CancellationToken ct) =>
        db
            .BankAccounts.AsNoTracking()
            .SingleOrDefaultAsync(x => x.Id == id && x.DeletedAt == null, ct);

    public async Task<IReadOnlyList<BankAccount>> ListByStatusAsync(
        string? status,
        string? ownerKind,
        int skip,
        int take,
        string? sortBy,
        bool descending,
        CancellationToken ct
    )
    {
        var records = ByStatus(status, ownerKind);
        var sorted = sortBy switch
        {
            "holder" => descending ? records.OrderByDescending(x => x.AccountHolderName) : records.OrderBy(x => x.AccountHolderName),
            "status" => descending ? records.OrderByDescending(x => x.Status) : records.OrderBy(x => x.Status),
            _ => records.OrderByDescending(x => x.CreatedAt),
        };
        return await sorted
            .ThenByDescending(x => x.Id)
            .Skip(skip)
            .Take(take)
            .ToListAsync(ct);
    }

    public Task<int> CountByStatusAsync(string? status, string? ownerKind, CancellationToken ct) =>
        ByStatus(status, ownerKind).CountAsync(ct);

    private IQueryable<BankAccount> ByStatus(string? status, string? ownerKind)
    {
        var linked = db.BankAccounts.AsNoTracking().Where(x => x.DeletedAt == null);
        if (status != null)
        {
            linked = linked.Where(x => x.Status == status);
        }
        return ownerKind == null ? linked : linked.Where(x => x.OwnerKind == ownerKind);
    }
}
