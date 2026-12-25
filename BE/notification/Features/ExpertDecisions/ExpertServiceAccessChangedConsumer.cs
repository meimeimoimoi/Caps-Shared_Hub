using System.Text.Json;
using Caps.Contracts;
using Caps.Notification.Data;
using Caps.Notification.Email;
using Caps.Notification.Entities;
using Caps.Notification.Features.Realtime;
using MassTransit;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Caps.Notification.Features.ExpertDecisions;

/// <summary>
/// Final approval, return for review, suspension (or its notice) or reinstatement of a service: keeps an in-app notification,
/// then emails the expert. A redelivered message reuses the stored row and only sends a missing email.
/// </summary>
public sealed class ExpertServiceAccessChangedConsumer(
    NotificationDbContext db,
    IEmailSender sender,
    IOptions<AppLinkOptions> links,
    TimeProvider clock,
    NotificationPush push
) : IConsumer<ExpertServiceAccessChangedEvent>
{
    public const string Type = "EXPERT_SERVICE_ACCESS_CHANGED";

    public async Task Consume(ConsumeContext<ExpertServiceAccessChangedEvent> context)
    {
        var m = context.Message;
        var ct = context.CancellationToken;
        // A notice leads to the violations page, where the expert can ask for an excuse
        var notice = m.Change is "HIDE_NOTICE" or "SUSPEND_NOTICE";
        var link = notice
            ? "/expert/availability"
            : $"{ExpertCompetencyDecidedConsumer.QualificationsPath}/{m.QualificationId}";
        var notification = await db.Notifications.FirstOrDefaultAsync(
            x => x.SourceEventId == m.Id,
            ct
        );
        if (notification == null)
        {
            var data = JsonSerializer.Serialize(
                new
                {
                    qualificationId = m.QualificationId,
                    serviceCode = m.ServiceCode,
                    serviceName = m.ServiceName,
                    change = m.Change,
                    note = notice ? m.Note : null,
                    link,
                }
            );
            notification = UserNotification.Create(m.UserId, m.Id, Type, data, m.ChangedAt);
            db.Notifications.Add(notification);
            await db.SaveChangesAsync(ct);
            await push.CreatedAsync(notification, ct);
        }
        if (notification.EmailSentAt != null)
            return;

        var content = ExpertDecisionEmailTemplate.Build(m, links.Value.Link(link));
        await sender.SendAsync(
            new EmailMessage(
                m.Email,
                content.Subject,
                content.Text,
                content.Html,
                [EmailAssets.Logo]
            ),
            ct
        );
        notification.MarkEmailSent(clock.GetUtcNow());
        await db.SaveChangesAsync(ct);
    }
}
