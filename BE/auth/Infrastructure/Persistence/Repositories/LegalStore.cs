using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Features.Users;
using Caps.Auth.Domain.Users;
using Caps.Common.Application;
using Caps.Common.Domain;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Permission = Caps.Common.Application.Permission;

namespace Caps.Auth.Infrastructure.Persistence.Repositories;

public sealed class LegalStore(
    AuthDbContext db,
    TimeProvider clock,
    IRealtimeNotifier? realtime = null
) : ILegalStore
{
    public Task<Dictionary<Guid, string>> UserNamesAsync(Guid[] ids, CancellationToken ct) =>
        db.Set<User>()
            .Where(user => ids.Contains(user.Id))
            .ToDictionaryAsync(user => user.Id, user => user.FullName, ct);

    public async Task<LegalItem[]> LibraryAsync(CancellationToken ct)
    {
        var rows = db.Set<LegalRevision>().AsNoTracking();
        var now = clock.GetUtcNow();
        var heads = await rows.Where(r =>
                r.PublishedAt != null
                || !rows.Any(n => n.Kind == r.Kind && n.RevisionNumber > r.RevisionNumber)
            )
            .OrderByDescending(r => r.CreatedAt)
            .ThenByDescending(r => r.Version)
            .Select(r => new
            {
                Row = r,
                Replaced = rows.Any(n =>
                    n.Kind == r.Kind
                    && n.Version > r.Version
                    && n.EffectiveAt <= now
                    && !n.WithdrawnEarly
                ),
                AppliedTo = rows.Where(n => n.PreviousId == r.Id && n.Kind != r.Kind)
                    .Select(n => n.Kind)
                    .FirstOrDefault(),
            })
            .ToArrayAsync(ct);
        return heads
            .Select(r => new LegalItem(
                r.Row.Kind,
                r.Row.Id,
                r.Row.Version,
                r.Row.CreatedAt,
                r.Row.PublishedAt,
                r.Row.EffectiveAt,
                System.Text.Json.JsonSerializer.Deserialize<LegalCopy>(r.Row.Content)!.Vi.Title,
                r.AppliedTo,
                r.Row.Status(now, r.Replaced)
            ))
            .ToArray();
    }

    public async Task<LegalRevision[]> ReadAsync(
        string kind,
        bool history,
        DateTimeOffset now,
        CancellationToken ct
    )
    {
        var rows = db.Set<LegalRevision>().AsNoTracking().Where(x => x.Kind == kind);
        if (!history)
        {
            var current = rows.Where(x => x.EffectiveAt <= now && !x.WithdrawnEarly)
                .OrderByDescending(x => x.Version)
                .Take(1);
            rows = current.Concat(
                rows.Where(x =>
                    x.Restriction == null
                    && x.EffectiveAt > now
                    && x.PublishedAt <= now
                    && !current.Any(y => y.Version >= x.Version)
                )
            );
        }
        return await rows.OrderByDescending(x => x.RevisionNumber).ToArrayAsync(ct);
    }

    public Task<int> ReceiptCountAsync(
        DateTimeOffset now,
        LegalEventsQuery query,
        CancellationToken ct
    )
    {
        return ReceiptRows(now, query).CountAsync(ct);
    }

    private IQueryable<LegalAcceptance> ReceiptRows(DateTimeOffset now, LegalEventsQuery query)
    {
        var revisions = db.Set<LegalRevision>().Where(x => x.PublishedAt <= now);
        if (!string.IsNullOrWhiteSpace(query.Kind))
            revisions = revisions.Where(x => x.Kind == query.Kind);
        if (query.Version is int version)
            revisions = revisions.Where(x => x.Version == version);
        var result = db.Set<LegalAcceptance>()
            .AsNoTracking()
            .Where(a => revisions.Any(r => r.Id == a.RevisionId));
        if (query.From is { } fromDate)
            result = result.Where(a => a.AcceptedAt >= fromDate);
        if (query.Until is { } until)
            result = result.Where(a => a.AcceptedAt < until);
        if (!string.IsNullOrWhiteSpace(query.Search))
        {
            var term =
                "%" + query.Search.Replace("!", "!!").Replace("%", "!%").Replace("_", "!_") + "%";
            var users = db.Set<User>().Where(u => EF.Functions.ILike(u.FullName, term, "!"));
            result = result.Where(a => users.Any(u => u.Id == a.UserId));
        }
        return result;
    }

    public Task<LegalEvent[]> EventsAsync(
        LegalEventsQuery query,
        DateTimeOffset now,
        CancellationToken ct
    )
    {
        var rows = db.Set<LegalRevision>().AsNoTracking().Where(x => x.PublishedAt <= now);
        var receipts = db.Set<LegalAcceptance>().AsNoTracking();
        if (query.Recipient is Guid user)
        {
            return rows.Where(x => x.Restriction == null)
                .Where(x =>
                    !rows.Any(y =>
                        !y.WithdrawnEarly
                        && y.Kind == x.Kind
                        && y.EffectiveAt <= now
                        && y.Version > x.Version
                    )
                )
                .Where(x =>
                    x.EffectiveAt > now
                    || (
                        x.RequireAcceptance
                        && !receipts.Any(a => a.RevisionId == x.Id && a.UserId == user)
                    )
                )
                .OrderBy(x => x.EffectiveAt)
                .Select(x => new LegalEvent(
                    x.Kind,
                    x.Id,
                    x.Version,
                    x.EffectiveAt!.Value,
                    null,
                    null,
                    null,
                    x.RequireAcceptance
                ))
                .ToArrayAsync(ct);
        }
        return (
            from a in ReceiptRows(now, query)
            join r in rows on a.RevisionId equals r.Id
            orderby a.AcceptedAt descending, a.UserId, r.Id
            select new LegalEvent(
                r.Kind,
                r.Id,
                r.Version,
                r.EffectiveAt!.Value,
                a.AcceptedAt,
                a.UserId,
                a.Language,
                r.RequireAcceptance
            )
        )
            .Skip((query.Page - 1) * query.PageSize)
            .Take(query.PageSize)
            .ToArrayAsync(ct);
    }

    public Task<LegalSource?> SourceAsync(
        string kind,
        Guid revision,
        string language,
        CancellationToken ct
    )
    {
        if (language is not ("vi" or "en"))
            throw LegalSource.Invalid();
        var ids = db.Set<LegalRevision>()
            .Where(x => x.Id == revision && x.Kind == kind)
            .Select(x => language == "vi" ? x.SourceViId : x.SourceEnId);
        return db.Set<LegalSource>()
            .AsNoTracking()
            .SingleOrDefaultAsync(s => ids.Contains(s.Id), ct);
    }

    public async Task AppendAsync(
        LegalRevision revision,
        LegalSource? vi,
        LegalSource? en,
        CancellationToken ct
    )
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        if (revision.PreviousId is Guid previous)
        {
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT pg_advisory_xact_lock(hashtextextended({previous.ToString()},0))",
                ct
            );
            if (await db.Set<LegalRevision>().AnyAsync(r => r.PreviousId == previous, ct))
            {
                throw new AppException(
                    ErrorType.Conflict,
                    "LEGAL_CHANGED",
                    "Reload the latest revision."
                );
            }
        }
        if (vi != null)
            db.Add(vi);
        if (en != null)
            db.Add(en);
        db.Add(revision);
        try
        {
            await db.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
        }
        catch (DbUpdateException e)
            when (e.InnerException is PostgresException { SqlState: "23505" })
        {
            throw new AppException(
                ErrorType.Conflict,
                "LEGAL_CHANGED",
                "Reload the latest revision."
            );
        }
        if (realtime != null)
            await realtime.ChangedAsync("legal.documents", [], [Permission.UserManage], ct);
    }

    public Task<LegalAcceptance?> ReceiptAsync(Guid id, Guid user, CancellationToken ct) =>
        db.Set<LegalAcceptance>()
            .AsNoTracking()
            .SingleOrDefaultAsync(x => x.RevisionId == id && x.UserId == user, ct);

    public async Task AcceptAsync(LegalAcceptance acceptance, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var row = await LockedAsync(acceptance.RevisionId, ct);
        if (row.Restriction != null || await ReplacedAsync(row, clock.GetUtcNow(), ct))
            throw new AppException(ErrorType.Conflict, "LEGAL_CHANGED", "Reload the version.");
        db.Add(acceptance);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException e)
            when (e.InnerException is PostgresException { SqlState: "23505" })
        {
            db.Entry(acceptance).State = EntityState.Detached;
            return;
        }
        await tx.CommitAsync(ct);
        if (realtime != null)
        {
            await realtime.ChangedAsync("legal.receipts", [], [Permission.UserManage], ct);
            await realtime.ChangedAsync("legal.accepted", [acceptance.UserId], [], ct);
        }
    }

    private async Task<LegalRevision> LockedAsync(Guid id, CancellationToken ct) =>
        await db.Set<LegalRevision>()
            .FromSqlInterpolated(
                $"SELECT * FROM identity.legal_revision WHERE \"Id\" = {id} FOR UPDATE"
            )
            .SingleOrDefaultAsync(ct)
        ?? throw new AppException(ErrorType.Conflict, "LEGAL_CHANGED", "Reload the version.");

    private Task<bool> ReplacedAsync(LegalRevision row, DateTimeOffset now, CancellationToken ct) =>
        db.Set<LegalRevision>()
            .AnyAsync(
                n =>
                    n.Kind == row.Kind
                    && n.Version > row.Version
                    && n.EffectiveAt <= now
                    && !n.WithdrawnEarly,
                ct
            );

    public Task<LegalStatusChange[]> ChangesAsync(string kind, CancellationToken ct) =>
        (
            from c in db.Set<LegalStatusChange>().AsNoTracking()
            join r in db.Set<LegalRevision>() on c.RevisionId equals r.Id
            where r.Kind == kind
            orderby c.ChangedAt descending
            select c
        ).ToArrayAsync(ct);

    public async Task ChangeAsync(ChangeLegalStatusCommand command, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var row = await LockedAsync(command.RevisionId, ct);
        var now = clock.GetUtcNow();
        if (row.Kind != command.Kind)
            throw new AppException(ErrorType.Conflict, "LEGAL_CHANGED", "Reload the version.");
        db.Add(
            row.ChangeStatus(
                command.Actor,
                command.Action,
                command.Reason,
                now,
                await ReplacedAsync(row, now, ct),
                command.Expected
            )
        );
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        if (realtime != null)
            await realtime.ChangedAsync("legal.documents", [], [Permission.UserManage], ct);
    }
}
