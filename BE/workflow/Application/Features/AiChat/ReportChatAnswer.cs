using System.Text.Json;
using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain.Exceptions;
using Caps.Workflow.Domain.Workspace;
using static Caps.Workflow.Application.AiChat.DTOs.ChatDtos;

namespace Caps.Workflow.Application.Features.AiChat;

/// <summary>Use case for a user reporting that an AI answer in their conversation is wrong.</summary>
public static class ReportChatAnswer
{
    /// <summary>How many messages before the reported one go into the snapshot (three question/answer turns).</summary>
    public const int ContextMessages = 6;

    /// <summary>The report: a reason, and optionally the wrong citation, the wrong passage and the right source.</summary>
    public sealed record ReportChatAnswerCommand(
        Guid UserId,
        Guid MessageId,
        string? Reason,
        string? ReasonNote,
        int? CitationIndex,
        string? QuotedText,
        string? SuggestedSource
    );

    /// <summary>Checks the user owns the answer, snapshots the turns around it and stores the report.</summary>
    public sealed class ReportChatAnswerHandler(
        IConversationRepository conversations,
        IChatMessageRepository messages,
        IChatAnswerReportRepository reports,
        IUnitOfWork unitOfWork,
        TimeProvider clock
    ) : ICommandHandler<ReportChatAnswerCommand, ChatAnswerReportSummary>
    {
        public async Task<ChatAnswerReportSummary> HandleAsync(
            ReportChatAnswerCommand command,
            CancellationToken ct
        )
        {
            var message =
                await messages.GetByIdAsync(command.MessageId, ct)
                ?? throw WorkflowErrors.MessageNotFound(command.MessageId);
            var conversation =
                await conversations.GetByIdAsync(message.ConversationId, ct)
                ?? throw WorkflowErrors.ConversationNotFound(message.ConversationId);
            if (conversation.UserId != command.UserId)
            {
                throw WorkflowErrors.ConversationAccessDenied();
            }
            // The unique index is the last guard; this gives the user a readable error first
            if (await reports.ExistsAsync(message.Id, command.UserId, ct))
            {
                throw WorkflowErrors.ChatAnswerAlreadyReported();
            }

            var history = await messages.GetByConversationIdAsync(message.ConversationId, ct);
            var report = ChatAnswerReport.Create(
                message,
                command.UserId,
                command.Reason,
                command.ReasonNote,
                command.CitationIndex,
                ParseCitations(message.Citations)?.Count ?? 0,
                command.QuotedText,
                command.SuggestedSource,
                Snapshot(history, message.Id),
                clock.GetUtcNow()
            );
            reports.Add(report);
            await unitOfWork.SaveChangesAsync(ct);
            return ChatAnswerReportSummary.From(report);
        }

        /// <summary>The reported message and up to <see cref="ContextMessages"/> messages before it, as JSON.</summary>
        private static string Snapshot(IReadOnlyList<ChatMessage> history, Guid messageId)
        {
            var end = history.ToList().FindIndex(m => m.Id == messageId);
            var start = Math.Max(0, end - ContextMessages);
            var turns = history
                .Skip(start)
                .Take(end - start + 1)
                .Select(m => new ChatReportSnapshotMessage(
                    m.Id,
                    m.Sender,
                    m.Content,
                    ParseCitations(m.Citations),
                    m.CreatedAt
                ));
            return JsonSerializer.Serialize(turns);
        }

        private static List<CitationDto>? ParseCitations(string? json) =>
            string.IsNullOrWhiteSpace(json)
                ? null
                : JsonSerializer.Deserialize<List<CitationDto>>(json);
    }
}
