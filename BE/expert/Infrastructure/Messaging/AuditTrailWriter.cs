using System.Text.Json;
using Caps.Common.Domain;
using Caps.Contracts;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Domain.Applications;
using Caps.Expert.Domain.Qualifications;
using Caps.Expert.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Caps.Expert.Infrastructure.Messaging;

/// <summary>Adds the audit event to the outbox table; saved by the caller's unit of work.</summary>
public sealed class AuditTrailWriter(ExpertDbContext db) : IAuditTrail
{
    private static readonly JsonSerializerOptions DetailJson = new(JsonSerializerDefaults.Web);

    public void Record(
        string entityType,
        Guid entityId,
        string action,
        Guid? actorUserId,
        DateTimeOffset now,
        object? detail = null
    )
    {
        // The decision and the state transition are one event. Reuse the history id so the
        // SaveChanges hook skips that row, without suppressing other transitions in this save.
        var eventId = UuidV7.NewGuid();
        if (action == AuditActions.EligibilityDecided)
        {
            var change = db
                .ChangeTracker.Entries<ExpertApplicationEvent>()
                .Where(e =>
                    e.State == EntityState.Added
                    && e.Entity.ApplicationId == entityId
                    && e.Entity.ActorUserId == actorUserId
                    && e.Entity.CreatedAt == now
                )
                .Select(e => e.Entity)
                .SingleOrDefault();
            if (change != null)
                eventId = change.Id;
            detail = new
            {
                fromStatus = change?.FromStatus,
                toStatus = change?.ToStatus,
                result = "SUCCESS",
            };
        }
        else if (
            action
            is AuditActions.CompetencyDecided
                or AuditActions.FinalApproved
                or AuditActions.ReturnedForReview
                or AuditActions.RestrictionNoticed
                or AuditActions.ServiceSuspended
                or AuditActions.ServiceReinstated
        )
        {
            var change = db
                .ChangeTracker.Entries<QualificationEvent>()
                .Where(e =>
                    e.State == EntityState.Added
                    && e.Entity.QualificationId == entityId
                    && e.Entity.CreatedAt == now
                )
                .Select(e => e.Entity)
                .SingleOrDefault();
            if (change != null)
                eventId = change.Id;
            detail = new
            {
                fromStatus = change?.FromStatus,
                toStatus = change?.ToStatus,
                result = "SUCCESS",
            };
        }
        var message = new AuditRecordedEvent(
            eventId,
            "expert",
            entityType,
            entityId,
            action,
            actorUserId,
            detail == null ? null : JsonSerializer.Serialize(detail, DetailJson),
            now
        );
        db.NotificationOutbox.Add(
            new NotificationOutboxEntry
            {
                Id = message.Id,
                MessageType = nameof(AuditRecordedEvent),
                Payload = JsonSerializer.Serialize(message),
                CreatedAt = now,
            }
        );
    }
}
