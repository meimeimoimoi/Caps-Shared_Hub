using System.Buffers.Binary;
using System.Text.Json;
using Caps.Contracts;
using Caps.Notification.Data;
using Caps.Notification.Entities;
using Microsoft.EntityFrameworkCore;

namespace Caps.Notification.Features.AuditLogs;

public sealed class SensitiveAuditPolicy(
    NotificationDbContext db,
    IConfiguration configuration,
    TimeProvider clock,
    DisputeAuditArchive? archive = null,
    AuditAccountNameClient? accountNames = null
)
{
    public const string Access = "SENSITIVE_REVIEW_ACCESS";
    public const string DownloadAlert = "SENSITIVE_DOWNLOAD_ALERT";

    // Only known ordinary actions expire here. Case, document and dispute history
    // require their own authoritative settlement, dispute and hold checks.
    private static readonly string[] ChatActions =
    [
        "AI_CONVERSATION_CREATED",
        "AI_CONVERSATION_DELETED",
        "AI_CONVERSATION_EXPIRED",
        "AI_QUESTION_SENT",
        "AI_CLARIFICATION_SENT",
        "AI_ANSWER_RECORDED",
        "AI_ANSWER_FAILED",
        "AI_ANSWER_REPORTED",
        "AI_DRAFT_PREPARED",
    ];
    private static readonly string[] PolicyActions =
    [
        "POLICY_PROPOSED",
        "POLICY_APPROVED",
        "POLICY_REJECTED",
    ];
    private static readonly string[] ClosureActions =
    [
        "CLOSURE_REQUESTED",
        "CLOSURE_REVIEW_PROPOSED",
        "CLOSURE_REVIEW_APPROVED",
        "CLOSURE_REVIEW_REJECTED",
    ];

    private static readonly System.Linq.Expressions.Expression<Func<AuditLog, bool>> Ordinary =
        row =>
            (
                (row.Action == Access && row.Service == "expert")
                || (
                    row.Service == "workflow"
                    && row.EntityType == "DOCUMENT"
                    && row.Action == "FILE_STORAGE_REFUSED"
                )
                || (
                    row.Service == "auth"
                    && row.EntityType == "USER"
                    && row.Action == "STAFF_PASSKEY_VERIFIED"
                )
                || (
                    row.Service == "workflow"
                    && row.EntityType == "AI_CONVERSATION"
                    && ChatActions.Contains(row.Action)
                )
                || (
                    row.Service == "workflow"
                    && row.EntityType == "RETENTION_POLICY"
                    && PolicyActions.Contains(row.Action)
                )
                || (
                    row.Service == "auth"
                    && row.EntityType == "ACCOUNT_CLOSURE"
                    && ClosureActions.Contains(row.Action)
                )
                || (
                    row.Service == "expert"
                    && row.EntityType == "EXPERT_UPLOAD"
                    && row.Action == "EVIDENCE_UPLOAD_REFUSED"
                )
            );
    private static readonly Func<AuditLog, bool> IsOrdinary = Ordinary.Compile();

    private const int Threshold = 5;
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(10);

    public async Task<IReadOnlyList<UserNotification>> RecordAsync(
        AuditRecordedEvent entry,
        CancellationToken ct
    )
    {
        var now = clock.GetUtcNow();
        var disputeAccess =
            entry.Action == Access
            && entry.Service == "workflow"
            && entry.EntityType == "REVIEW_CASE";
        if (
            RetentionEnabled
            && !disputeAccess
            && entry.OccurredAt < now.AddMonths(-12)
            && IsOrdinary(
                AuditLog.Record(
                    entry.Id,
                    entry.Service,
                    entry.EntityType,
                    entry.EntityId,
                    entry.Action,
                    entry.ActorUserId,
                    null,
                    entry.OccurredAt
                )
            )
            && !HeldRecords().Contains(entry.EntityId)
        )
        {
            return [];
        }

        if (archive is not null && disputeAccess)
        {
            await archive.AppendAsync(entry, ct);
        }

        if (
            !configuration.GetValue<bool>("SensitiveAudit:DownloadAlertsEnabled")
            || entry.ActorUserId is not Guid actor
            || !IsOriginalDelivery(entry)
        )
        {
            await InsertAsync(entry, ct);
            return [];
        }

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        // Serialize the threshold and cooldown checks for the same account across consumers and replicas.
        var lockKey = BinaryPrimitives.ReadInt64LittleEndian(actor.ToByteArray());
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock({lockKey})",
            ct
        );
        var inserted = await InsertAsync(entry, ct);
        IReadOnlyList<UserNotification> notifications = [];
        if (
            inserted == 1
            && !await db.AuditLogs.AnyAsync(
                row =>
                    row.Action == DownloadAlert
                    && row.ActorUserId == actor
                    && row.CreatedAt > now - Window,
                ct
            )
        )
        {
            // Use the timestamp PostgreSQL actually stored. It can have less precision than OccurredAt.
            var storedAt = await db
                .AuditLogs.Where(row => row.Id == entry.Id)
                .Select(row => row.CreatedAt)
                .SingleAsync(ct);
            var records = await ListDeliveriesAsync(actor, storedAt, ct);
            if (FindAlertWindow(records, storedAt) is { } alertWindow)
            {
                var id = Guid.NewGuid();
                db.AuditLogs.Add(
                    AuditLog.Record(
                        id,
                        "notification",
                        "SENSITIVE_AUDIT",
                        id,
                        DownloadAlert,
                        actor,
                        JsonSerializer.Serialize(
                            new
                            {
                                outcome = DownloadAlert,
                                threshold = Threshold,
                                windowMinutes = 10,
                                windowStart = alertWindow.Start,
                                windowEnd = alertWindow.End,
                                recordCount = alertWindow.RecordCount,
                            }
                        ),
                        now
                    )
                );
                var recipients = accountNames is null
                    ? []
                    : await accountNames.GetAlertRecipientsAsync(actor, ct);
                var accountName =
                    recipients.Length > 0 && accountNames is not null
                        ? await accountNames.GetAsync(actor, ct)
                        : null;
                notifications = recipients
                    .Select(user =>
                        UserNotification.Create(
                            user,
                            Guid.NewGuid(),
                            DownloadAlert,
                            JsonSerializer.Serialize(
                                new
                                {
                                    accountName,
                                    occurredAt = alertWindow.End,
                                    recordCount = alertWindow.RecordCount,
                                }
                            ),
                            now
                        )
                    )
                    .ToArray();
                db.Notifications.AddRange(notifications);
                await db.SaveChangesAsync(ct);
            }
        }
        await tx.CommitAsync(ct);
        return notifications;
    }

    public async Task<int> PurgeAsync(CancellationToken ct)
    {
        if (!RetentionEnabled)
        {
            return 0;
        }

        var cutoff = clock.GetUtcNow().AddMonths(-12);
        var holds = HeldRecords();
        var batch = db
            .AuditLogs.Where(Ordinary)
            .Where(row => row.CreatedAt < cutoff && !holds.Contains(row.EntityId))
            .OrderBy(row => row.CreatedAt)
            .ThenBy(row => row.Id)
            .Take(1000)
            .Select(row => row.Id);
        return await db.AuditLogs.Where(row => batch.Contains(row.Id)).ExecuteDeleteAsync(ct);
    }

    private bool RetentionEnabled =>
        configuration.GetValue<bool>("SensitiveAudit:RetentionEnabled");

    private Guid[] HeldRecords() =>
        configuration
            .GetSection("SensitiveAudit:HeldRecordIds")
            .GetChildren()
            .Select(value => Guid.Parse(value.Value ?? ""))
            .ToArray();

    private Task<int> InsertAsync(AuditRecordedEvent entry, CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync(
            $"""
            INSERT INTO notification.audit_log
                (id, service, entity_type, entity_id, action, actor_user_id, detail, created_at)
            VALUES ({entry.Id}, {entry.Service}, {entry.EntityType}, {entry.EntityId}, {entry.Action},
                {entry.ActorUserId}, CAST({entry.Detail} AS jsonb), {entry.OccurredAt})
            ON CONFLICT (id) DO NOTHING
            """,
            ct
        );

    private Task<List<Delivery>> ListDeliveriesAsync(
        Guid actor,
        DateTimeOffset at,
        CancellationToken ct
    ) =>
        db
            .Database.SqlQuery<Delivery>(
                $"""
                SELECT entity_type AS "EntityType", entity_id AS "EntityId", created_at AS "At"
                FROM notification.audit_log
                WHERE actor_user_id = {actor} AND action = {Access}
                    AND created_at >= {at - Window} AND created_at <= {at + Window}
                    AND detail->>'outcome' = 'SERVER_WRITE_COMPLETED'
                    AND detail->>'fileId' IS NOT NULL
                    AND ((service = 'expert' AND detail->>'disclosure' = 'ORIGINAL')
                      OR (service = 'workflow' AND jsonb_exists(detail, 'previewRevision')
                          AND detail->>'previewRevision' IS NULL))
                ORDER BY created_at
                """
            )
            .ToListAsync(ct);

    private static bool IsOriginalDelivery(AuditRecordedEvent entry)
    {
        if (entry.Action != Access || entry.Detail is null)
        {
            return false;
        }

        using var document = JsonDocument.Parse(entry.Detail);
        var detail = document.RootElement;
        return detail.ValueKind == JsonValueKind.Object
            && detail.TryGetProperty("outcome", out var outcome)
            && outcome.ValueKind == JsonValueKind.String
            && outcome.ValueEquals("SERVER_WRITE_COMPLETED")
            && detail.TryGetProperty("fileId", out var fileId)
            && fileId.ValueKind == JsonValueKind.String
            && fileId.TryGetGuid(out _)
            && (
                (
                    entry.Service == "expert"
                    && detail.TryGetProperty("disclosure", out var disclosure)
                    && disclosure.ValueKind == JsonValueKind.String
                    && disclosure.ValueEquals("ORIGINAL")
                )
                || (
                    entry.Service == "workflow"
                    && detail.TryGetProperty("previewRevision", out var revision)
                    && revision.ValueKind == JsonValueKind.Null
                )
            );
    }

    private static (DateTimeOffset Start, DateTimeOffset End, int RecordCount)? FindAlertWindow(
        IReadOnlyList<Delivery> records,
        DateTimeOffset at
    )
    {
        var counts = new Dictionary<(string, Guid), int>();
        var left = 0;
        foreach (var record in records)
        {
            var key = (record.EntityType, record.EntityId);
            counts[key] = counts.GetValueOrDefault(key) + 1;
            while (records[left].At < record.At - Window)
            {
                var expired = records[left++];
                var expiredKey = (expired.EntityType, expired.EntityId);
                if (--counts[expiredKey] == 0)
                {
                    counts.Remove(expiredKey);
                }
            }
            if (record.At >= at && records[left].At <= at && counts.Count >= Threshold)
            {
                return (records[left].At, record.At, counts.Count);
            }
        }
        return null;
    }

    private sealed record Delivery(string EntityType, Guid EntityId, DateTimeOffset At);
}
