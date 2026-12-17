using System.Text.Json;
using Caps.Contracts;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Persistence;

namespace Caps.Workflow.Infrastructure.Messaging;

/// <summary>Writes chat answer report events to the workflow outbox so they commit atomically with the report.</summary>
public sealed class OutboxChatReportEvents(WorkflowDbContext db, TimeProvider clock)
    : IChatReportEvents
{
    public Task ResolvedAsync(ChatAnswerReport report, CancellationToken ct)
    {
        var message = new ChatAnswerReportResolvedEvent(
            report.Id,
            report.Id,
            report.ConversationId,
            report.MessageId,
            report.ReporterUserId,
            report.Status,
            report.AdminReply,
            report.ResolvedAt ?? clock.GetUtcNow()
        );
        db.EventOutbox.Add(
            new EventOutboxEntry
            {
                Id = report.Id,
                MessageType = typeof(ChatAnswerReportResolvedEvent).FullName!,
                Payload = JsonSerializer.Serialize(message),
                CreatedAt = clock.GetUtcNow(),
            }
        );
        return Task.CompletedTask;
    }
}

/// <summary>Development without RabbitMQ: chat report events are dropped.</summary>
public sealed class NoChatReportEvents : IChatReportEvents
{
    public Task ResolvedAsync(ChatAnswerReport report, CancellationToken ct) => Task.CompletedTask;
}
