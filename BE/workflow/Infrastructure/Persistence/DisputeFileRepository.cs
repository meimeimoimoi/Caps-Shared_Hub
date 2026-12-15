using System.Text.Json;
using Caps.Contracts;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Infrastructure.Messaging;
using Microsoft.EntityFrameworkCore;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>EF storage for dispute file reviews and their access decisions.</summary>
public sealed class DisputeFileRepository(WorkflowDbContext db) : IDisputeFileRepository
{
    public Task<DisputeFileAccess?> FindAsync(Guid disputeId, Guid fileId, CancellationToken ct) =>
        db.Set<DisputeFileAccess>()
            .SingleOrDefaultAsync(x => x.DisputeId == disputeId && x.FileId == fileId, ct);

    public Task<DisputeFileAccess[]> ListAsync(Guid disputeId, CancellationToken ct) =>
        db.Set<DisputeFileAccess>()
            .AsNoTracking()
            .Where(x => x.DisputeId == disputeId)
            .ToArrayAsync(ct);

    public void Add(DisputeFileAccess access) => db.Add(access);

    public void Record(DisputeFileEvent entry) => db.Add(entry);

    public void RecordAccess(
        Guid caseId,
        DisputeFileEvent entry,
        string? previewRevision = null,
        Guid? accessId = null
    )
    {
        Record(entry);
        var message = new AuditRecordedEvent(
            entry.Id,
            "workflow",
            "REVIEW_CASE",
            caseId,
            "SENSITIVE_REVIEW_ACCESS",
            entry.ActorId,
            JsonSerializer.Serialize(
                new
                {
                    disputeId = entry.DisputeId,
                    fileId = entry.FileId,
                    grantId = entry.RequestId,
                    outcome = entry.Action,
                    reason = entry.ReasonCode,
                    previewRevision,
                    accessId = accessId ?? entry.Id,
                }
            ),
            entry.At
        );
        db.EventOutbox.Add(
            new EventOutboxEntry
            {
                Id = message.Id,
                MessageType = typeof(AuditRecordedEvent).FullName!,
                Payload = JsonSerializer.Serialize(message),
                CreatedAt = entry.At,
            }
        );
    }

    public Task<string?> FindPublishedImageAsync(
        Guid disputeId,
        Guid fileId,
        CancellationToken ct
    ) =>
        db.Set<DisputeFileEvent>()
            .AsNoTracking()
            .Where(x =>
                x.DisputeId == disputeId
                && x.FileId == fileId
                && x.Action == "PUBLISH_IMAGE_PREVIEW"
            )
            .OrderByDescending(x => x.At)
            .ThenByDescending(x => x.Id)
            .Select(x => x.ReasonCode)
            .FirstOrDefaultAsync(ct);
}
