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
/// Decision on a field request: keeps an in-app notification for the expert, then emails them. A redelivered message
/// reuses the stored row and only sends the email if it has not gone out yet.
/// </summary>
public sealed class ExpertFieldChangeDecidedConsumer(
    NotificationDbContext db,
    IEmailSender sender,
    IOptions<AppLinkOptions> links,
    TimeProvider clock,
    NotificationPush push
) : IConsumer<ExpertFieldChangeDecidedEvent>
{
    public const string Type = "EXPERT_FIELD_CHANGE_DECIDED";
    private const string FieldsPath = "/expert/bio";

    public async Task Consume(ConsumeContext<ExpertFieldChangeDecidedEvent> context)
    {
        var m = context.Message;
        var ct = context.CancellationToken;
        var notification = await db.Notifications.FirstOrDefaultAsync(
            x => x.SourceEventId == m.Id,
            ct
        );
        if (notification == null)
        {
            var data = JsonSerializer.Serialize(
                new
                {
                    field = m.Field,
                    outcome = m.Outcome,
                    link = FieldsPath,
                }
            );
            notification = UserNotification.Create(m.UserId, m.Id, Type, data, m.DecidedAt);
            db.Notifications.Add(notification);
            await db.SaveChangesAsync(ct);
            await push.CreatedAsync(notification, ct);
        }
        // A revoked field is sent even for a profile without an email: workflow needs it
        if (notification.EmailSentAt != null || m.Email.Length == 0)
            return;

        var content = ExpertDecisionEmailTemplate.Build(m, links.Value.Link(FieldsPath));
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
