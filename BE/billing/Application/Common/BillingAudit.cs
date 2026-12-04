using System.Text.Json;
using Caps.Billing.Application.Abstractions;
using Caps.Common.Domain;
using Caps.Contracts;

namespace Caps.Billing.Application.Common;

/// <summary>
/// Puts a staff money action in the shared audit log (notification's audit_log, searched by System Admins). It goes
/// through the outbox in the action's own transaction, so a rolled back action leaves no entry.
/// </summary>
public static class BillingAudit
{
    public const string Payout = "PAYOUT";
    public const string BankAccount = "BANK_ACCOUNT";

    private static readonly JsonSerializerOptions DetailJson = new(JsonSerializerDefaults.Web);

    public static void Record(
        IBillingNotificationOutbox outbox,
        string entityType,
        Guid entityId,
        string action,
        Guid actorUserId,
        DateTimeOffset now,
        object detail
    ) =>
        outbox.Enqueue(
            new AuditRecordedEvent(
                UuidV7.NewGuid(),
                "billing",
                entityType,
                entityId,
                action,
                actorUserId,
                JsonSerializer.Serialize(detail, DetailJson),
                now
            ),
            now
        );
}
