using System.Text.Json;
using Caps.Contracts;
using Caps.Notification.Data;
using Caps.Notification.Email;
using Caps.Notification.Entities;
using Caps.Notification.Features.ExpertDecisions;
using Caps.Notification.Features.Realtime;
using MassTransit;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Caps.Notification.Features.ReviewCases;

/// <summary>
/// The client's answer, or the expert's delivery or fix, is due in a few hours: reminds that party in the app and
/// by email. A redelivered message reuses the stored row and only sends the email once.
/// </summary>
public sealed class ReviewCaseWorkDueConsumer(
    NotificationDbContext db,
    IEmailSender sender,
    IOptions<AppLinkOptions> links,
    TimeProvider clock,
    NotificationPush push
) : IConsumer<ReviewCaseWorkDueEvent>
{
    public const string Type = "REVIEW_CASE_WORK_DUE";

    public async Task Consume(ConsumeContext<ReviewCaseWorkDueEvent> context)
    {
        var m = context.Message;
        var ct = context.CancellationToken;
        var path =
            m.Status == "AWAITING_USER_INFORMATION"
                ? $"/cases/{m.ReviewCaseId}"
                : $"/expert/cases/{m.ReviewCaseId}";
        var notification = await db.Notifications.FirstOrDefaultAsync(
            x => x.SourceEventId == m.Id,
            ct
        );
        if (notification == null)
        {
            var data = JsonSerializer.Serialize(
                new
                {
                    reviewCaseId = m.ReviewCaseId,
                    status = m.Status,
                    dueAt = m.DueAt,
                    link = path,
                }
            );
            notification = UserNotification.Create(m.UserId, m.Id, Type, data, m.OccurredAt);
            db.Notifications.Add(notification);
            await db.SaveChangesAsync(ct);
            await push.CreatedAsync(notification, ct);
        }
        // Cases booked before the email was kept have none: in-app only
        if (notification.EmailSentAt != null || m.Email is null)
        {
            return;
        }

        var content = ExpertDecisionEmailTemplate.Build(m, m.Email, links.Value.Link(path));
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
