using System.Text.Json;
using System.Text.Json.Serialization;
using Caps.Common.Domain;
using Caps.Contracts;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Messaging;
using Microsoft.EntityFrameworkCore;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>
/// FIX-06 4C: turns the rows a save adds (case moves, case messages and files, file opens, document versions,
/// AI chat turns and reports) into AuditRecordedEvent outbox rows in the same transaction. Only ids, codes and
/// versions leave workflow, never message text, file names, notes, answers or figures. Temporary chats are never
/// saved, so they never reach here. A new row's id is its event id, so a resent event is stored once.
/// </summary>
internal static class ActivityAudit
{
    private const string Case = "REVIEW_CASE";
    private const string Chat = "AI_CONVERSATION";
    private static readonly JsonSerializerOptions DetailJson = new()
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    public static async Task AddAsync(WorkflowDbContext db, CancellationToken ct)
    {
        var entries = db
            .ChangeTracker.Entries()
            .Where(e => e.State is EntityState.Added or EntityState.Deleted)
            .ToList();
        var events = new List<AuditRecordedEvent>();
        foreach (var entry in entries)
        {
            var added = entry.State == EntityState.Added;
            switch (entry.Entity)
            {
                case ReviewStatusHistory h when added:
                {
                    var version = await ExpertVersionAsync(db, h.ReviewCaseId, h.CreatedAt, ct);
                    events.Add(
                        Event(
                            h.Id,
                            Case,
                            h.ReviewCaseId,
                            "CASE_" + h.ToStatus,
                            h.ActorUserId,
                            h.CreatedAt,
                            new
                            {
                                fromStatus = h.FromStatus,
                                toStatus = h.ToStatus,
                                versionId = version?.Id,
                                version = version?.No,
                            }
                        )
                    );
                    break;
                }
                case CaseMessage m when added:
                    events.Add(
                        Event(
                            m.Id,
                            Case,
                            m.ReviewCaseId,
                            "CASE_MESSAGE_SENT",
                            m.SenderUserId,
                            m.CreatedAt,
                            new { actorRole = m.SenderRole }
                        )
                    );
                    break;
                case ReviewAttachment a when added:
                    events.Add(
                        Event(
                            a.Id,
                            Case,
                            a.ReviewCaseId,
                            "CASE_FILE_ATTACHED",
                            a.UploadedBy,
                            a.UploadedAt,
                            new { attachmentId = a.Id, infoRequestId = a.InfoRequestId }
                        )
                    );
                    break;
                case CaseFileOpen o when added:
                    events.Add(
                        Event(
                            o.Id,
                            Case,
                            o.ReviewCaseId,
                            "CASE_FILE_OPENED",
                            o.UserId,
                            o.OpenedAt,
                            null
                        )
                    );
                    break;
                case DocumentVersion v when added:
                    events.Add(
                        Event(
                            v.Id,
                            "DOCUMENT",
                            v.DocumentId,
                            "DOCUMENT_VERSION_ADDED",
                            v.CreatedBy,
                            v.CreatedAt,
                            new
                            {
                                versionId = v.Id,
                                version = v.VersionNo,
                                versionType = v.VersionType,
                                caseId = v.ReviewCaseId,
                            }
                        )
                    );
                    break;
                case Conversation c when added:
                    events.Add(
                        Event(
                            c.Id,
                            Chat,
                            c.Id,
                            "AI_CONVERSATION_CREATED",
                            c.UserId,
                            c.CreatedAt,
                            null
                        )
                    );
                    break;
                case Conversation c:
                    events.Add(
                        Event(
                            UuidV7.NewGuid(),
                            Chat,
                            c.Id,
                            "AI_CONVERSATION_DELETED",
                            c.UserId,
                            DateTimeOffset.UtcNow,
                            null
                        )
                    );
                    break;
                case ChatMessage m when added:
                {
                    var asked = m.Sender == ChatMessageSender.User;
                    var action =
                        !asked ? "AI_ANSWER_RECORDED"
                        : m.RootQuestionId != null || m.ClarificationRound > 0
                            ? "AI_CLARIFICATION_SENT"
                        : "AI_QUESTION_SENT";
                    events.Add(
                        Event(
                            m.Id,
                            Chat,
                            m.ConversationId,
                            action,
                            asked ? m.Conversation?.UserId : null,
                            m.CreatedAt,
                            new
                            {
                                questionId = m.RootQuestionId ?? m.Id,
                                answerStatus = m.AnswerStatus,
                            }
                        )
                    );
                    break;
                }
                case ChatAnswerReport r when added:
                    events.Add(
                        Event(
                            r.Id,
                            Chat,
                            r.ConversationId,
                            "AI_ANSWER_REPORTED",
                            r.ReporterUserId,
                            r.CreatedAt,
                            new { messageId = r.MessageId, reasonCode = r.Reason }
                        )
                    );
                    break;
            }
        }
        Queue(db, events);
    }

    internal static void Queue(WorkflowDbContext db, IEnumerable<AuditRecordedEvent> events)
    {
        foreach (var message in events.Where(x => !db.EventOutbox.Local.Any(o => o.Id == x.Id)))
        {
            db.EventOutbox.Add(
                new EventOutboxEntry
                {
                    Id = message.Id,
                    MessageType = typeof(AuditRecordedEvent).FullName!,
                    Payload = JsonSerializer.Serialize(message),
                    CreatedAt = message.OccurredAt,
                }
            );
        }
    }

    // Bulk deletes bypass SaveChanges. This insert uses the same transaction, without flushing tracked changes.
    internal static Task<int> QueueBulkAsync(
        WorkflowDbContext db,
        AuditRecordedEvent message,
        CancellationToken ct
    )
    {
        if (db.Database.CurrentTransaction == null)
            throw new InvalidOperationException("Bulk audit requires the deletion transaction.");
        return db.Database.ExecuteSqlInterpolatedAsync(
            $"""
            INSERT INTO review.event_outbox(id, message_type, payload, created_at)
            VALUES ({message.Id}, {typeof(AuditRecordedEvent).FullName}, {JsonSerializer.Serialize(
                message
            )}, {message.OccurredAt})
            """,
            ct
        );
    }

    // The expert's latest version of the case at this move: V1 when delivered, V2 after a fix, the one confirmed
    private static async Task<(Guid Id, int No)?> ExpertVersionAsync(
        WorkflowDbContext db,
        Guid caseId,
        DateTimeOffset at,
        CancellationToken ct
    )
    {
        var added = db
            .ChangeTracker.Entries<DocumentVersion>()
            .Where(e =>
                e.State == EntityState.Added
                && e.Entity.ReviewCaseId == caseId
                && e.Entity.CreatedAt <= at
                && e.Entity.VersionType == DocumentVersion.ExpertReviewed
            )
            .Select(e => e.Entity)
            .MaxBy(v => v.VersionNo);
        if (added is not null)
        {
            return (added.Id, added.VersionNo);
        }
        var saved = await db
            .DocumentVersions.AsNoTracking()
            .Where(v =>
                v.ReviewCaseId == caseId
                && v.VersionType == DocumentVersion.ExpertReviewed
                && v.CreatedAt <= at
            )
            .OrderByDescending(v => v.VersionNo)
            .Select(v => new { v.Id, v.VersionNo })
            .FirstOrDefaultAsync(ct);
        return saved is null ? null : (saved.Id, saved.VersionNo);
    }

    internal static AuditRecordedEvent Event(
        Guid id,
        string entityType,
        Guid entityId,
        string action,
        Guid? actor,
        DateTimeOffset at,
        object? detail
    ) =>
        new(
            id,
            "workflow",
            entityType,
            entityId,
            action,
            actor,
            detail is null ? null : JsonSerializer.Serialize(detail, DetailJson),
            at
        );
}
