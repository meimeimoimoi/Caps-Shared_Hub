using System.Text.Json;
using Caps.Contracts;
using Caps.Notification.Data;
using Caps.Notification.Entities;
using Caps.Notification.Features.Realtime;
using MassTransit;
using Microsoft.EntityFrameworkCore;

namespace Caps.Notification.Features.Notifications;

public sealed class TemplateDecidedConsumer(NotificationDbContext db, NotificationPush push)
    : IConsumer<TemplateDecidedEvent>
{
    public async Task Consume(ConsumeContext<TemplateDecidedEvent> context)
    {
        var message = context.Message;
        var ct = context.CancellationToken;
        if (await db.Notifications.AnyAsync(n => n.SourceEventId == message.Id, ct))
            return;
        var data = JsonSerializer.Serialize(
            new
            {
                message.TemplateId,
                message.Code,
                message.Status,
            },
            JsonSerializerOptions.Web
        );
        var notification = UserNotification.Create(
            message.MakerId,
            message.Id,
            "TEMPLATE_DECIDED",
            data,
            message.OccurredAt
        );
        db.Notifications.Add(notification);
        await db.SaveChangesAsync(ct);
        await push.CreatedAsync(notification, ct);
    }
}
