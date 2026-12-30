using Caps.Expert.Application.Abstractions;
using Caps.Expert.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Caps.Expert.Infrastructure.Jobs;

/// <summary>
/// Every 5 minutes, erases identity images whose purpose ended (IdentityDocument.DueErasure) and keeps the
/// receipt. A failed delete leaves the row untouched and is retried on the next pass.
/// </summary>
public sealed class IdentityDocumentSweepJob(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<IdentityDocumentSweepJob> logger
) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(5), clock);
        do
        {
            try
            {
                await SweepAsync(stoppingToken);
            }
            catch (Exception e) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning(
                    "Identity images could not be swept ({Type}); retrying in 5 minutes.",
                    e.GetType().Name
                );
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    public async Task SweepAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ExpertDbContext>();
        var now = clock.GetUtcNow();
        var candidates = await (
            from d in db.IdentityDocuments.AsNoTracking()
            join app in db.ExpertApplications on d.ApplicationId equals app.Id
            where
                d.ErasedAt == null
                && !db.IdentityDocumentHolds.Any(h => h.DocumentId == d.Id && h.ReleasedAt == null)
            select new
            {
                Document = d,
                app.Status,
                app.EarliestReapplyAt,
                app.ExpertProfile.UserId,
            }
        ).ToListAsync(ct);
        foreach (var row in candidates)
        {
            if (row.Document.DueErasure(row.Status, row.EarliestReapplyAt, now) == null)
                continue;
            try
            {
                await EraseIfDueAsync(row.Document.Id, row.UserId, ct);
            }
            catch (Exception e) when (!ct.IsCancellationRequested)
            {
                logger.LogWarning(
                    "Identity image {DocumentId} could not be erased ({Type}).",
                    row.Document.Id,
                    e.GetType().Name
                );
            }
        }
    }

    private async Task EraseIfDueAsync(Guid documentId, Guid owner, CancellationToken ct)
    {
        // Never reuse a tracked candidate or a failed save in another deletion.
        await using var scope = scopes.CreateAsyncScope();
        var services = scope.ServiceProvider;
        var db = services.GetRequiredService<ExpertDbContext>();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await services.GetRequiredService<IApplicantLock>().AcquireAsync(owner, ct);
        var row = await (
            from d in db.IdentityDocuments
            join app in db.ExpertApplications on d.ApplicationId equals app.Id
            where d.Id == documentId && app.ExpertProfile.UserId == owner && d.ErasedAt == null
            select new
            {
                Document = d,
                app.Status,
                app.EarliestReapplyAt,
            }
        ).SingleOrDefaultAsync(ct);
        var now = clock.GetUtcNow();
        if (
            row == null
            || row.Document.DueErasure(row.Status, row.EarliestReapplyAt, now) is not { } reason
            || await services
                .GetRequiredService<IIdentityDocumentRepository>()
                .IsHeldAsync(documentId, ct)
        )
        {
            return;
        }
        var storage = services.GetRequiredService<IIdentityDocumentStorage>();
        await storage.DeleteAsync(row.Document.StorageKey, ct);
        row.Document.MarkErased(reason, now);
        services
            .GetRequiredService<IAuditTrail>()
            .Record(
                "EXPERT_APPLICATION",
                row.Document.ApplicationId,
                "IDENTITY_ERASED",
                null,
                now,
                new
                {
                    versionId = documentId,
                    reasonCode = reason,
                    actorRole = "SYSTEM",
                    result = "SUCCESS",
                }
            );
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }
}
