using System.Text.Encodings.Web;
using Caps.Contracts;
using Caps.Notification.Data;
using Caps.Notification.Email;
using Caps.Notification.Entities;
using Caps.Notification.Features.Realtime;
using MassTransit;
using Microsoft.EntityFrameworkCore;

namespace Caps.Notification.Features.Accounts;

/// <summary>Stores and emails a recovery alert to the affected staff account.</summary>
public sealed class StaffPasskeyRecoveryNoticeConsumer(
    NotificationDbContext db,
    IEmailSender sender,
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
            notice.Approved ? Approved : Requested,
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
            var subject = notice.Approved
                ? "Đã duyệt phục hồi passkey – Shared Hub"
                : "Có yêu cầu phục hồi passkey – Shared Hub";
            var body = notice.Approved
                ? "Yêu cầu phục hồi passkey cho tài khoản staff của bạn đã được duyệt. Passkey và phiên đăng nhập cũ đã bị thu hồi. Liên hệ System Admin qua kênh nội bộ đã xác minh để đăng ký lại thiết bị."
                : "Một System Admin đã tạo yêu cầu phục hồi passkey cho tài khoản staff của bạn. Yêu cầu đang chờ người thứ hai duyệt.";
            const string help =
                "Nếu bạn không yêu cầu việc này, hãy liên hệ người phụ trách bảo mật của Shared Hub qua kênh nội bộ.";
            await sender.SendAsync(
                new EmailMessage(
                    notice.Email,
                    subject,
                    $"{body}\n\n{help}",
                    $"<p>{HtmlEncoder.Default.Encode(body)}</p><p>{HtmlEncoder.Default.Encode(help)}</p>",
                    []
                ),
                ct
            );
            row.MarkEmailSent(clock.GetUtcNow());
            await db.SaveChangesAsync(ct);
        }
        await tx.CommitAsync(ct);
    }
}
