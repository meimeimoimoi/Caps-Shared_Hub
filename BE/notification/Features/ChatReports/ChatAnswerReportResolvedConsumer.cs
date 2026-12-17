using System.Text.Json;
using Caps.Contracts;
using Caps.Notification.Entities;
using Caps.Notification.Features.Notifications;
using Caps.Notification.Features.Realtime;
using MassTransit;

namespace Caps.Notification.Features.ChatReports;

/// <summary>
/// Records an in-app notification for the reporting user when a chat answer report is resolved
/// and pushes it over SignalR (no email is sent).
/// </summary>
public sealed class ChatAnswerReportResolvedConsumer(
    IUserNotificationInbox inbox,
    INotificationPush push
) : IConsumer<ChatAnswerReportResolvedEvent>
{
    public const string Type = "CHAT_ANSWER_REPORT_RESOLVED";

    public async Task Consume(ConsumeContext<ChatAnswerReportResolvedEvent> context)
    {
        var m = context.Message;
        var ct = context.CancellationToken;
        var link = $"/ai-assistant?conversationId={m.ConversationId}&messageId={m.MessageId}";
        var data = JsonSerializer.Serialize(
            new
            {
                reportId = m.ReportId,
                conversationId = m.ConversationId,
                messageId = m.MessageId,
                status = m.Status,
                adminReply = m.AdminReply,
                link,
            }
        );
        var notification = UserNotification.Create(
            m.ReporterUserId,
            m.Id,
            Type,
            data,
            m.OccurredAt
        );
        if (await inbox.TryAddAsync(notification, ct))
        {
            await push.CreatedAsync(notification, ct);
        }
    }
}
