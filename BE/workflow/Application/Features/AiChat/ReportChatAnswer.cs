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
    /// <summary>The report: a reason, and optionally the wrong citation, the wrong passage and the right source.</summary>
    public sealed record ReportChatAnswerCommand(
        Guid UserId,
        Guid MessageId,
        string? Reason,
        string? ReasonNote,
        int? CitationIndex,
        string? QuotedText,
        string? SuggestedSource,
        ChatScope? Temporary = null
    );

    /// <summary>Checks the user owns the answer, snapshots the turns around it and stores the report.</summary>
    public sealed class ReportChatAnswerHandler(
        IConversationRepository conversations,
        IChatMessageRepository messages,
        IChatAnswerReportRepository reports,
        IUnitOfWork unitOfWork,
        TimeProvider clock,
        IEnumerable<ITemporaryChatStore>? stores = null
    ) : ICommandHandler<ReportChatAnswerCommand, ChatAnswerReportSummary>
    {
        public async Task<ChatAnswerReportSummary> HandleAsync(
            ReportChatAnswerCommand command,
            CancellationToken ct
        )
        {
            ChatMessage message;
            IReadOnlyList<ChatMessage> history;
            if (command.Temporary is { } scope)
            {
                if (!scope.Temporary || scope.Owner != command.UserId)
                {
                    throw WorkflowErrors.ConversationAccessDenied();
                }
                var store = stores?.SingleOrDefault() ?? throw CommonErrors.NotFound();
                var turn = store.Begin(scope, []);
                history = turn.History;
                store.Finish(turn, null, null);
                message =
                    history.SingleOrDefault(m => m.Id == command.MessageId)
                    ?? throw WorkflowErrors.MessageNotFound(command.MessageId);
            }
            else
            {
                message =
                    await messages.GetByIdAsync(command.MessageId, ct)
                    ?? throw WorkflowErrors.MessageNotFound(command.MessageId);
                var conversation =
                    await conversations.GetByIdAsync(message.ConversationId, ct)
                    ?? throw WorkflowErrors.ConversationNotFound(message.ConversationId);
                if (conversation.UserId != command.UserId)
                {
                    throw WorkflowErrors.ConversationAccessDenied();
                }
                history = await messages.GetByConversationIdAsync(message.ConversationId, ct);
            }
            // The unique index is the last guard; this gives the user a readable error first
            if (await reports.ExistsAsync(message.Id, command.UserId, ct))
            {
                throw WorkflowErrors.ChatAnswerAlreadyReported();
            }

            var report = ChatAnswerReport.Create(
                message,
                command.UserId,
                command.Reason,
                command.ReasonNote,
                command.CitationIndex,
                ParseCitations(message.Citations)?.Count ?? 0,
                command.QuotedText,
                command.SuggestedSource,
                Snapshot(history, message),
                clock.GetUtcNow()
            );
            reports.Add(report);
            await unitOfWork.SaveChangesAsync(ct);
            return ChatAnswerReportSummary.From(report);
        }

        /// <summary>Keep only the reported answer and its own question, excluding unrelated turns.</summary>
        private static string Snapshot(IReadOnlyList<ChatMessage> history, ChatMessage answer)
        {
            var preceding = history.TakeWhile(m => m.Id != answer.Id).ToArray();
            var question = answer.RootQuestionId is { } root
                ? preceding.LastOrDefault(m => m.Id == root && m.Sender == ChatMessageSender.User)
                : preceding.LastOrDefault();
            var turns = new List<ChatReportSnapshotMessage>();
            if (
                question?.Sender == ChatMessageSender.User
                && question.ConversationId == answer.ConversationId
            )
            {
                turns.Add(
                    new(question.Id, question.Sender, question.Content, null, question.CreatedAt)
                );
            }
            turns.Add(
                new(
                    answer.Id,
                    answer.Sender,
                    answer.Content,
                    ParseCitations(answer.Citations),
                    answer.CreatedAt
                )
            );
            return JsonSerializer.Serialize(turns);
        }

        private static List<CitationDto>? ParseCitations(string? json) =>
            string.IsNullOrWhiteSpace(json)
                ? null
                : JsonSerializer.Deserialize<List<CitationDto>>(json);
    }
}
