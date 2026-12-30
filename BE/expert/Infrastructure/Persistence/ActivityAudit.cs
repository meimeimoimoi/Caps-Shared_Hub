using System.Text.Json;
using Caps.Contracts;
using Caps.Expert.Application.Common;
using Caps.Expert.Domain.Applications;
using Caps.Expert.Domain.Qualifications;
using Caps.Expert.Domain.Reviews;
using Caps.Expert.Infrastructure.Messaging;
using Microsoft.EntityFrameworkCore;

namespace Caps.Expert.Infrastructure.Persistence;

/// <summary>
/// FIX-06 4C: turns the Gate 1 and Gate 2 history rows a save adds (submissions, claims, supplements,
/// decisions) into AuditRecordedEvent outbox rows in the same transaction. Only ids and status codes leave
/// expert, never notes, reasons, files or identity data. A row's id is its event id, so a resent event is stored
/// once.
/// </summary>
internal static class ActivityAudit
{
    public static void Add(ExpertDbContext db)
    {
        var events = db
            .ChangeTracker.Entries()
            .Where(e => e.State == EntityState.Added)
            .Select(e =>
                e.Entity switch
                {
                    ExpertApplicationEvent x => Event(
                        x.Id,
                        AuditActions.Application,
                        x.ApplicationId,
                        "APPLICATION_" + x.ToStatus,
                        x.ActorUserId,
                        x.CreatedAt,
                        new { fromStatus = x.FromStatus, toStatus = x.ToStatus }
                    ),
                    QualificationEvent x => Event(
                        x.Id,
                        AuditActions.Qualification,
                        x.QualificationId,
                        "QUALIFICATION_" + x.ToStatus,
                        x.ActorUserId,
                        x.CreatedAt,
                        new { fromStatus = x.FromStatus, toStatus = x.ToStatus }
                    ),
                    ReviewClaimEvent x => Event(
                        x.Id,
                        "EXPERT_REVIEW",
                        x.ReviewId,
                        "REVIEW_" + x.Action,
                        x.ActorUserId,
                        x.CreatedAt,
                        new { gate = x.Gate }
                    ),
                    _ => null,
                }
            )
            .OfType<AuditRecordedEvent>()
            .Where(x => !db.NotificationOutbox.Local.Any(o => o.Id == x.Id))
            .ToList();
        foreach (var message in events)
        {
            db.NotificationOutbox.Add(
                new NotificationOutboxEntry
                {
                    Id = message.Id,
                    MessageType = nameof(AuditRecordedEvent),
                    Payload = JsonSerializer.Serialize(message),
                    CreatedAt = message.OccurredAt,
                }
            );
        }
    }

    private static AuditRecordedEvent Event(
        Guid id,
        string entityType,
        Guid entityId,
        string action,
        Guid actor,
        DateTimeOffset at,
        object detail
    ) =>
        new(
            id,
            "expert",
            entityType,
            entityId,
            action,
            actor,
            JsonSerializer.Serialize(detail),
            at
        );
}
