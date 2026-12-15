using Caps.Contracts;
using Caps.Notification.Features.Realtime;
using MassTransit;

namespace Caps.Notification.Features.AuditLogs;

/// <summary>Stores a staff action reported by another service. A redelivered event finds its row and stops.</summary>
public sealed class AuditRecordedConsumer(SensitiveAuditPolicy policy, NotificationPush push)
    : IConsumer<AuditRecordedEvent>
{
    public async Task Consume(ConsumeContext<AuditRecordedEvent> context)
    {
        var ct = context.CancellationToken;
        var notices = await policy.RecordAsync(context.Message, ct);
        foreach (var notice in notices)
        {
            await push.CreatedAsync(notice, ct);
        }
    }
}
