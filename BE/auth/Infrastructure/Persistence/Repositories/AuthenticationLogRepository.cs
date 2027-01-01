using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Domain.Sessions;
using Microsoft.EntityFrameworkCore;

namespace Caps.Auth.Infrastructure.Persistence.Repositories;

/// <summary>EF Core reads of the authentication log and its holds.</summary>
public sealed class AuthenticationLogRepository(AuthDbContext db) : IAuthenticationLogRepository
{
    public Task<AuthenticationLog?> FindEntryAsync(Guid entryId, CancellationToken ct) =>
        db.AuthenticationLogs.AsNoTracking().SingleOrDefaultAsync(x => x.Id == entryId, ct);

    public async Task<(IReadOnlyList<AuthenticationLog> Items, int Total)> ListAsync(
        Guid? userId,
        string? eventType,
        DateTimeOffset? since,
        DateTimeOffset? until,
        int page,
        int pageSize,
        string? search,
        CancellationToken ct,
        bool oldestFirst = false,
        string? sortBy = null
    )
    {
        var query = db.AuthenticationLogs.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var pattern =
                "%" + search.Replace("!", "!!").Replace("%", "!%").Replace("_", "!_") + "%";
            query = query.Where(x =>
                db.Users.Any(u =>
                    u.Id == x.UserId
                    && (
                        EF.Functions.ILike(u.FullName, pattern, "!")
                        || EF.Functions.ILike(u.Email, pattern, "!")
                    )
                )
            );
        }
        if (userId is { } user)
            query = query.Where(x => x.UserId == user);
        if (!string.IsNullOrWhiteSpace(eventType))
            query = query.Where(x => x.EventType == eventType);
        if (since is { } start)
            query = query.Where(x => x.OccurredAt >= start);
        if (until is { } end)
            query = query.Where(x => x.OccurredAt < end);
        var total = await query.CountAsync(ct);
        if (sortBy is "name" or "email")
        {
            var accounts = query.Select(entry => new
            {
                Entry = entry,
                Key = db.Users.Where(user => user.Id == entry.UserId)
                    .Select(user => sortBy == "name" ? user.FullName : user.Email)
                    .FirstOrDefault(),
            });
            var presentFirst = accounts.OrderBy(row => row.Key == null || row.Key == "");
            var sorted = oldestFirst
                ? presentFirst.ThenBy(row => row.Key)
                : presentFirst.ThenByDescending(row => row.Key);
            var accountItems = await sorted
                .ThenByDescending(row => row.Entry.OccurredAt)
                .ThenByDescending(row => row.Entry.Id)
                .Skip((page - 1) * pageSize)
                .Take(pageSize)
                .Select(row => row.Entry)
                .ToListAsync(ct);
            return (accountItems, total);
        }
        var ordered = oldestFirst
            ? query.OrderBy(x => x.OccurredAt).ThenBy(x => x.Id)
            : query.OrderByDescending(x => x.OccurredAt).ThenByDescending(x => x.Id);
        var items = await ordered
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(ct);
        return (items, total);
    }

    public async Task<IReadOnlyList<AuthenticationLog>> ListForUserAsync(
        Guid userId,
        DateTimeOffset since,
        int limit,
        CancellationToken ct
    ) =>
        await db
            .AuthenticationLogs.AsNoTracking()
            .Where(x =>
                x.UserId == userId
                && x.OccurredAt >= since
                && (
                    x.EventType == AuthenticationLog.Events.LoginSucceeded
                    || x.EventType == AuthenticationLog.Events.LoginFailed
                )
            )
            .OrderByDescending(x => x.OccurredAt)
            .ThenByDescending(x => x.Id)
            .Take(limit)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<AuthenticationLogHold>> ListActiveHoldsAsync(
        Guid userId,
        CancellationToken ct
    ) =>
        await db
            .AuthenticationLogHolds.AsNoTracking()
            .Where(x => x.UserId == userId && x.ReleasedAt == null)
            .OrderBy(x => x.PlacedAt)
            .ToListAsync(ct);

    public Task<AuthenticationLogHold?> FindHoldAsync(Guid holdId, CancellationToken ct) =>
        db.AuthenticationLogHolds.SingleOrDefaultAsync(x => x.Id == holdId, ct);

    public void AddHold(AuthenticationLogHold hold) => db.AuthenticationLogHolds.Add(hold);
}
