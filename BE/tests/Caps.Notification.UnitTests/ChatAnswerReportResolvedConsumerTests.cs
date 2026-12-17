using System.Reflection;
using System.Text.Json;
using Caps.Contracts;
using Caps.Notification.Entities;
using Caps.Notification.Features.ChatReports;
using Caps.Notification.Features.Notifications;
using Caps.Notification.Features.Realtime;
using MassTransit;

namespace Caps.Notification.UnitTests;

public sealed class ChatAnswerReportResolvedConsumerTests
{
    private static readonly DateTimeOffset OccurredAt = new(2026, 12, 17, 8, 30, 0, TimeSpan.Zero);

    [Theory]
    [InlineData("CONFIRMED", "Updated the cited circular.")]
    [InlineData("CONFIRMED", null)]
    [InlineData("NOT_AN_ERROR", "The answer matches the current decree.")]
    [InlineData("NOT_AN_ERROR", null)]
    public async Task Consuming_resolved_event_stores_notification_and_pushes_realtime(
        string status,
        string? adminReply
    )
    {
        var inbox = new FakeInbox();
        var push = new FakePush();
        var consumer = new ChatAnswerReportResolvedConsumer(inbox, push);
        var evt = CreateEvent(status, adminReply);

        await consumer.Consume(ContextOf(evt));

        var stored = Assert.Single(inbox.Items);
        var pushed = Assert.Single(push.Pushed);
        Assert.Same(stored, pushed);

        Assert.Equal(evt.ReporterUserId, stored.UserId);
        Assert.Equal(evt.Id, stored.SourceEventId);
        Assert.Equal(ChatAnswerReportResolvedConsumer.Type, stored.Type);
        Assert.Equal("CHAT_ANSWER_REPORT_RESOLVED", stored.Type);
        Assert.Equal(evt.OccurredAt, stored.CreatedAt);
        Assert.Null(stored.EmailSentAt);
        Assert.Null(stored.ReadAt);

        using var doc = JsonDocument.Parse(stored.Data);
        var root = doc.RootElement;
        Assert.Equal(evt.ReportId, root.GetProperty("reportId").GetGuid());
        Assert.Equal(evt.ConversationId, root.GetProperty("conversationId").GetGuid());
        Assert.Equal(evt.MessageId, root.GetProperty("messageId").GetGuid());
        Assert.Equal(status, root.GetProperty("status").GetString());

        var replyProp = root.GetProperty("adminReply");
        if (adminReply is null)
        {
            Assert.Equal(JsonValueKind.Null, replyProp.ValueKind);
        }
        else
        {
            Assert.Equal(adminReply, replyProp.GetString());
        }

        var expectedLink =
            $"/ai-assistant?conversationId={evt.ConversationId}&messageId={evt.MessageId}";
        Assert.Equal(expectedLink, root.GetProperty("link").GetString());
    }

    [Fact]
    public async Task Consuming_same_event_twice_is_idempotent_and_does_not_push_twice()
    {
        var inbox = new FakeInbox();
        var push = new FakePush();
        var consumer = new ChatAnswerReportResolvedConsumer(inbox, push);
        var evt = CreateEvent("CONFIRMED", "Fixed.");

        await consumer.Consume(ContextOf(evt));
        await consumer.Consume(ContextOf(evt));

        Assert.Single(inbox.Items);
        Assert.Single(push.Pushed);
    }

    [Fact]
    public async Task Consuming_distinct_events_stores_and_pushes_each()
    {
        var inbox = new FakeInbox();
        var push = new FakePush();
        var consumer = new ChatAnswerReportResolvedConsumer(inbox, push);
        var first = CreateEvent("CONFIRMED", "First");
        var second = CreateEvent("NOT_AN_ERROR", null);

        await consumer.Consume(ContextOf(first));
        await consumer.Consume(ContextOf(second));

        Assert.Equal(2, inbox.Items.Count);
        Assert.Equal(2, push.Pushed.Count);
    }

    private static ChatAnswerReportResolvedEvent CreateEvent(string status, string? adminReply)
    {
        var reportId = Guid.NewGuid();
        return new ChatAnswerReportResolvedEvent(
            Id: reportId,
            ReportId: reportId,
            ConversationId: Guid.NewGuid(),
            MessageId: Guid.NewGuid(),
            ReporterUserId: Guid.NewGuid(),
            Status: status,
            AdminReply: adminReply,
            OccurredAt: OccurredAt
        );
    }

    private static ConsumeContext<ChatAnswerReportResolvedEvent> ContextOf(
        ChatAnswerReportResolvedEvent message,
        CancellationToken ct = default
    )
    {
        var proxy = DispatchProxy.Create<
            ConsumeContext<ChatAnswerReportResolvedEvent>,
            ConsumeContextProxy
        >();
        ((ConsumeContextProxy)(object)proxy).Init(message, ct);
        return proxy;
    }

    public class ConsumeContextProxy : DispatchProxy
    {
        private ChatAnswerReportResolvedEvent _message = default!;
        private CancellationToken _ct;

        public void Init(ChatAnswerReportResolvedEvent message, CancellationToken ct)
        {
            _message = message;
            _ct = ct;
        }

        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args) =>
            targetMethod?.Name switch
            {
                "get_Message" => _message,
                "get_CancellationToken" => _ct,
                _ => throw new NotSupportedException(targetMethod?.Name),
            };
    }

    private sealed class FakeInbox : IUserNotificationInbox
    {
        public List<UserNotification> Items { get; } = [];

        public Task<bool> TryAddAsync(UserNotification notification, CancellationToken ct)
        {
            if (Items.Any(x => x.SourceEventId == notification.SourceEventId))
            {
                return Task.FromResult(false);
            }

            Items.Add(notification);
            return Task.FromResult(true);
        }
    }

    private sealed class FakePush : INotificationPush
    {
        public List<UserNotification> Pushed { get; } = [];

        public Task CreatedAsync(UserNotification notification, CancellationToken ct)
        {
            Pushed.Add(notification);
            return Task.CompletedTask;
        }
    }
}
