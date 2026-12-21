using System.Text.Json;
using Caps.Billing.Application.Abstractions;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Contracts;

namespace Caps.Billing.Application.Features;

/// <summary>Records the type and size of a sensitive billing response without storing its values.</summary>
public sealed record RecordSensitiveBillingAccessCommand(
    Guid ActorId,
    string Disclosure,
    int RecordCount
);

internal sealed class RecordSensitiveBillingAccessHandler(
    IBillingNotificationOutbox outbox,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<RecordSensitiveBillingAccessCommand>
{
    public Task HandleAsync(RecordSensitiveBillingAccessCommand command, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var id = UuidV7.NewGuid();
        outbox.Enqueue(
            new AuditRecordedEvent(
                id,
                "billing",
                "BILLING_READ",
                id,
                "SENSITIVE_REVIEW_ACCESS",
                command.ActorId,
                JsonSerializer.Serialize(
                    new
                    {
                        disclosure = command.Disclosure,
                        recordCount = command.RecordCount,
                        outcome = "PREPARED",
                    }
                ),
                now
            ),
            now
        );
        return unitOfWork.SaveChangesAsync(ct);
    }
}
