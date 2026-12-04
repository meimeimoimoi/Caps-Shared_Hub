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
/// The applicant answered a Gate 1 request for more information: tells the reviewer who asked in the app, then
/// by email when their address is known. A redelivered message reuses the stored row and only sends the email
/// if it has not gone out yet.
/// </summary>
public sealed class ExpertApplicationSupplementedConsumer(
    NotificationDbContext db,
    IEmailSender sender,
    IOptions<AppLinkOptions> links,
    TimeProvider clock,
    NotificationPush push
) : IConsumer<ExpertApplicationSupplementedEvent>
{
    public const string Type = "EXPERT_APPLICATION_SUPPLEMENTED";

    public async Task Consume(ConsumeContext<ExpertApplicationSupplementedEvent> context)
    {
        var m = context.Message;
        var ct = context.CancellationToken;
        var path = m.QualificationId is { } qualificationId
            ? $"/reviewer/gate-2/{qualificationId}"
            : $"/reviewer/gate-1/{m.ApplicationId}";
        var notification = await db.Notifications.FirstOrDefaultAsync(
            x => x.SourceEventId == m.Id,
            ct
        );
        if (notification == null)
        {
            var data = JsonSerializer.Serialize(new { expertName = m.ExpertName, link = path });
            notification = UserNotification.Create(
                m.ReviewerUserId,
                m.Id,
                Type,
                data,
                m.OccurredAt
            );
            db.Notifications.Add(notification);
            await db.SaveChangesAsync(ct);
            await push.CreatedAsync(notification, ct);
        }
        if (notification.EmailSentAt != null || m.ReviewerEmail is not { Length: > 0 } email)
            return;

        var content = ExpertDecisionEmailTemplate.BuildSupplementAlert(
            m,
            email,
            links.Value.Link(path)
        );
        await sender.SendAsync(
            new EmailMessage(
                email,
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
