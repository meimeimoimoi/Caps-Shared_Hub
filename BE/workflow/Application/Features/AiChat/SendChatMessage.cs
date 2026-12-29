using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Domain.Exceptions;
using Caps.Workflow.Domain.Workspace;
using static Caps.Workflow.Application.AiChat.DTOs.ChatDtos;

namespace Caps.Workflow.Application.Features.AiChat;

/// <summary>Use case for sending a user question to the AI legal chatbot.</summary>
public static class SendChatMessage
{
    private const int MaxAssistantHistoryChars = 600;
    private const int MaxUserHistoryChars = 6000;

    /// <summary>Command to send a question in a conversation with an optional tax period.</summary>
    public sealed record SendChatMessageCommand(
        Guid ConversationId,
        Guid UserId,
        string Content,
        DateOnly? PeriodStart,
        DateOnly? PeriodEnd,
        Func<string, CancellationToken, Task>? OnStage = null,
        IReadOnlyList<ChatAttachmentInputDto>? Attachments = null,
        ChatContinuation? Continuation = null
    );

    /// <summary>Handles optional credit hold fallback, RAG query execution, usage tracking, and persistence.</summary>
    public sealed class SendChatMessageHandler(
        IConversationRepository conversationRepository,
        IChatMessageRepository chatMessageRepository,
        IRagQueryClient ragQueryClient,
        AiCreditChargeService aiCreditChargeService,
        IUnitOfWork unitOfWork,
        TimeProvider timeProvider,
        IUserTaxProfileRepository? userTaxProfileRepository = null,
        ILocalPrivacyJournal? privacy = null,
        IChatActivity? activity = null
    ) : ICommandHandler<SendChatMessageCommand, SendChatMessageResultDto>
    {
        public async Task<SendChatMessageResultDto> HandleAsync(
            SendChatMessageCommand command,
            CancellationToken ct
        )
        {
            var continuation = command.Continuation;
            if (
                continuation != null
                && (
                    continuation.Scope.Owner != command.UserId
                    || continuation.Scope.Conversation != command.ConversationId
                )
            )
            {
                throw WorkflowErrors.ConversationAccessDenied();
            }
            var temporary = continuation?.Scope.Temporary == true;
            var conversation = temporary
                ? new Conversation { Id = command.ConversationId, UserId = command.UserId }
                : await conversationRepository.GetByIdAsync(command.ConversationId, ct);
            if (conversation is null)
            {
                throw WorkflowErrors.ConversationNotFound(command.ConversationId);
            }

            if (conversation.UserId != command.UserId)
            {
                throw WorkflowErrors.ConversationAccessDenied();
            }

            var validatedAttachments = ChatTurnRunner.ValidateAndMapAttachments(
                continuation == null
                    ? command.Attachments
                    : continuation.Files.Concat(command.Attachments ?? []).ToArray()
            );

            var priorMessages = temporary
                ? continuation!.History
                : await chatMessageRepository.GetByConversationIdAsync(command.ConversationId, ct);
            var history = BuildHistory(priorMessages, command.Content);
            var profile =
                !temporary && userTaxProfileRepository is not null
                    ? await userTaxProfileRepository.GetByUserIdAsync(command.UserId, ct)
                    : null;
            var businessContext = BuildBusinessContext(
                profile,
                command.PeriodStart.HasValue || command.PeriodEnd.HasValue
            );

            var now = timeProvider.GetUtcNow();
            var userMessage = ChatMessage.CreateUserMessage(
                command.ConversationId,
                command.Content,
                command.PeriodStart,
                command.PeriodEnd,
                now
            );
            var ragRequest = new RagQueryRequest(
                command.ConversationId,
                command.Content,
                Clarification: null,
                command.PeriodStart,
                command.PeriodEnd,
                History: history,
                BusinessContext: businessContext,
                Attachments: validatedAttachments
            );

            return await ChatTurnRunner.RunAsync(
                conversation,
                command.UserId,
                userMessage,
                ragRequest,
                updateTitleWhenNew: true,
                chatMessageRepository,
                ragQueryClient,
                aiCreditChargeService,
                unitOfWork,
                timeProvider,
                ct,
                rootQuestionId: userMessage.Id,
                onStage: command.OnStage,
                temporary: temporary,
                activity: activity
            );
        }

        private List<RagHistoryTurn>? BuildHistory(
            IReadOnlyList<ChatMessage> messages,
            string question
        )
        {
            if (messages.Count == 0)
            {
                return null;
            }

            var ordered = messages
                .OrderBy(m => m.CreatedAt)
                .ThenBy(m => m.Sender == ChatMessageSender.User ? 0 : 1)
                .ToList();

            HashSet<int> excludedIndices = [];
            HashSet<Guid> excludedRootIds = [];

            for (var i = 0; i < ordered.Count; i++)
            {
                var message = ordered[i];
                if (
                    message.Sender != ChatMessageSender.AI
                    || message.AnswerStatus
                        is not (
                            ChatMessageAnswerStatus.Rejected
                            or ChatMessageAnswerStatus.InsufficientInformation
                        )
                )
                {
                    continue;
                }

                if (message.RootQuestionId is { } rootId)
                {
                    excludedRootIds.Add(rootId);
                }
                else
                {
                    excludedIndices.Add(i);
                    if (i > 0 && ordered[i - 1].Sender == ChatMessageSender.User)
                    {
                        excludedIndices.Add(i - 1);
                    }
                }
            }

            List<RagHistoryTurn> eligible = [];
            for (var i = 0; i < ordered.Count; i++)
            {
                if (excludedIndices.Contains(i))
                {
                    continue;
                }

                var message = ordered[i];
                if (
                    excludedRootIds.Contains(message.Id)
                    || (message.RootQuestionId is { } rootId && excludedRootIds.Contains(rootId))
                )
                {
                    continue;
                }

                var trimmed = message.Content.Trim();
                if (string.IsNullOrWhiteSpace(trimmed))
                {
                    continue;
                }

                var isUser = message.Sender == ChatMessageSender.User;
                var maxLength = isUser ? MaxUserHistoryChars : MaxAssistantHistoryChars;
                var content =
                    trimmed.Length > maxLength ? trimmed[..(maxLength - 3)] + "..." : trimmed;

                eligible.Add(
                    new RagHistoryTurn(
                        isUser ? "user" : "assistant",
                        content,
                        message.PeriodStart,
                        message.PeriodEnd
                    )
                );
            }

            if (eligible.Count == 0)
            {
                return null;
            }

            var limit = 2 * (privacy?.ReadSetting("pairs", null) ?? 6);
            return ChatWorkingFacts.Window(eligible, question, limit);
        }

        internal static RagBusinessContext? BuildBusinessContext(
            UserTaxProfile? profile,
            bool hasExplicitRequestPeriod
        )
        {
            if (profile is null)
            {
                return null;
            }

            var defaultPeriodStart = hasExplicitRequestPeriod ? null : profile.DefaultPeriodStart;
            var defaultPeriodEnd = hasExplicitRequestPeriod ? null : profile.DefaultPeriodEnd;

            if (
                !defaultPeriodStart.HasValue
                && !defaultPeriodEnd.HasValue
                && string.IsNullOrWhiteSpace(profile.RevenueTier)
                && string.IsNullOrWhiteSpace(profile.BusinessSector)
            )
            {
                return null;
            }

            return new RagBusinessContext(
                defaultPeriodStart,
                defaultPeriodEnd,
                profile.RevenueTier,
                profile.BusinessSector
            );
        }
    }
}
