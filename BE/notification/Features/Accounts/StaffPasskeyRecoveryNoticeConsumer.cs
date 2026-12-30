using Caps.Contracts;
using Caps.Notification.Data;
using Caps.Notification.Email;
using Caps.Notification.Entities;
using Caps.Notification.Features.AuthEmails;
using Caps.Notification.Features.Realtime;
using MassTransit;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Caps.Notification.Features.Accounts;

/// <summary>Stores and emails a recovery alert to the affected staff account.</summary>
public sealed class StaffPasskeyRecoveryNoticeConsumer(
    NotificationDbContext db,
    IEmailSender sender,
    IOptions<AppLinkOptions> links,
    TimeProvider clock,
    NotificationPush push
) : IConsumer<StaffPasskeyRecoveryNoticeEvent>
{
    public const string Requested = "STAFF_PASSKEY_RECOVERY_REQUESTED";
    public const string Approved = "STAFF_PASSKEY_RECOVERY_APPROVED";

    public async Task Consume(ConsumeContext<StaffPasskeyRecoveryNoticeEvent> context)
    {
        var notice = context.Message;
        var ct = context.CancellationToken;
        var notification = UserNotification.Create(
            notice.UserId,
            notice.Id,
            notice.Rejected ? "STAFF_PASSKEY_RECOVERY_REJECTED"
                : notice.Approved ? Approved
                : Requested,
            "{}",
            notice.OccurredAt
        );
        var created = await db.Database.ExecuteSqlInterpolatedAsync(
            $"""
            INSERT INTO notification.user_notification (id, user_id, source_event_id, type, data, created_at)
            VALUES ({notification.Id}, {notification.UserId}, {notification.SourceEventId},
                    {notification.Type}, CAST({notification.Data} AS jsonb), {notification.CreatedAt})
            ON CONFLICT (source_event_id) DO NOTHING
            """,
            ct
        );
        if (created == 1)
        {
            await push.CreatedAsync(notification, ct);
        }

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var row = await db
            .Notifications.FromSqlInterpolated(
                $"SELECT * FROM notification.user_notification WHERE source_event_id = {notice.Id} FOR UPDATE"
            )
            .SingleAsync(ct);
        if (row.EmailSentAt is null)
        {
            var content = AuthEmailTemplate.BuildRecoveryNotice(notice, links.Value);
            await sender.SendAsync(
                new EmailMessage(
                    notice.Email,
                    content.Subject,
                    content.Text,
                    content.Html,
                    [EmailAssets.Logo]
                ),
                ct
            );
            row.MarkEmailSent(clock.GetUtcNow());
            await db.SaveChangesAsync(ct);
        }
        await tx.CommitAsync(ct);
    }
}
