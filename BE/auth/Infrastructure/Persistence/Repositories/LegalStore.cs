using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.Features.Users;
using Caps.Auth.Domain.Users;
using Caps.Common.Domain;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Caps.Auth.Infrastructure.Persistence.Repositories;

public sealed class LegalStore(AuthDbContext db) : ILegalStore
{
    public async Task<LegalItem[]> LibraryAsync(CancellationToken ct)
    {
        var rows = db.Set<LegalRevision>().AsNoTracking();
        var heads = await rows.Where(r => !rows.Any(n => n.Kind == r.Kind && n.Version > r.Version))
            .OrderByDescending(r => r.CreatedAt)
            .Select(r => new
            {
                r.Kind,
                r.Id,
                r.Version,
                r.CreatedAt,
                r.PublishedAt,
                r.EffectiveAt,
                r.Content,
                AppliedTo = rows.Where(n => n.PreviousId == r.Id && n.Kind != r.Kind)
                    .Select(n => n.Kind)
                    .FirstOrDefault(),
            })
            .ToArrayAsync(ct);
        return heads
            .Select(r => new LegalItem(
                r.Kind,
                r.Id,
                r.Version,
                r.CreatedAt,
                r.PublishedAt,
                r.EffectiveAt,
                System.Text.Json.JsonSerializer.Deserialize<LegalCopy>(r.Content)!.Vi.Title,
                r.AppliedTo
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
            var current = rows.Where(x => x.EffectiveAt <= now)
                .OrderByDescending(x => x.Version)
                .Take(1);
            rows = current.Concat(rows.Where(x => x.EffectiveAt > now && x.PublishedAt <= now));
        }
        return await rows.OrderByDescending(x => x.Version).ToArrayAsync(ct);
    }

    public Task<LegalEvent[]> EventsAsync(
        Guid? recipient,
        DateTimeOffset now,
        int page,
        CancellationToken ct
    )
    {
        var rows = db.Set<LegalRevision>().AsNoTracking().Where(x => x.PublishedAt <= now);
        var receipts = db.Set<LegalAcceptance>().AsNoTracking();
        if (recipient is Guid user)
        {
            return rows.Where(x =>
                    x.EffectiveAt > now
                    || (
                        x.RequireAcceptance
                        && !rows.Any(y =>
                            y.Kind == x.Kind && y.EffectiveAt <= now && y.Version > x.Version
                        )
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
            from a in receipts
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
            .Skip((page - 1) * 30)
            .Take(30)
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
    }

    public Task<LegalAcceptance?> ReceiptAsync(Guid id, Guid user, CancellationToken ct) =>
        db.Set<LegalAcceptance>()
            .AsNoTracking()
            .SingleOrDefaultAsync(x => x.RevisionId == id && x.UserId == user, ct);

    public async Task AcceptAsync(LegalAcceptance acceptance, CancellationToken ct)
    {
        db.Add(acceptance);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException e)
            when (e.InnerException is PostgresException { SqlState: "23505" })
        {
            db.Entry(acceptance).State = EntityState.Detached;
        }
    }
}
