using System.Text.Json;
using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Domain.Exceptions;
using Caps.Workflow.Domain.Workspace;
using static Caps.Workflow.Application.AiChat.DTOs.ChatDtos;

namespace Caps.Workflow.Application.Features.AiChat;

/// <summary>Executes one RAG chat turn with quota/credit reservation, clarification rules, and atomic settlement.</summary>
internal static class ChatTurnRunner
{
    private const int MaxAttachmentCount = 3;
    private const int MaxFileNameLength = 255;
    private const int MaxContentTypeLength = 128;
    private const int MaxAttachmentBytes = 5 * 1024 * 1024;
    private const int MaxTotalAttachmentBytes = 10 * 1024 * 1024;
    private const int MaxEncodedCharsPerFile = 8_000_000;

    public static IReadOnlyList<RagChatAttachment>? ValidateAndMapAttachments(
        IReadOnlyList<ChatAttachmentInputDto>? attachments
    )
    {
        if (attachments is null || attachments.Count == 0)
        {
            return null;
        }

        if (attachments.Count > MaxAttachmentCount)
        {
            throw WorkflowErrors.InvalidChatAttachment(
                $"At most {MaxAttachmentCount} attachments are allowed per message."
            );
        }

        long totalBytes = 0;
        var mapped = new List<RagChatAttachment>(attachments.Count);

        foreach (var attachment in attachments)
        {
            if (string.IsNullOrWhiteSpace(attachment.FileName))
            {
                throw WorkflowErrors.InvalidChatAttachment("Attachment file name is required.");
            }

            var fileName = attachment.FileName.Trim();
            if (fileName.Length > MaxFileNameLength)
            {
                throw WorkflowErrors.InvalidChatAttachment(
                    $"Attachment file name '{fileName[..32]}...' exceeds {MaxFileNameLength} characters."
                );
            }

            var contentType = string.IsNullOrWhiteSpace(attachment.ContentType)
                ? null
                : attachment.ContentType.Trim();
            if (contentType?.Length > MaxContentTypeLength)
            {
                throw WorkflowErrors.InvalidChatAttachment(
                    $"Attachment '{fileName}' content type exceeds {MaxContentTypeLength} characters."
                );
            }

            if (string.IsNullOrWhiteSpace(attachment.ContentBase64))
            {
                throw WorkflowErrors.InvalidChatAttachment(
                    $"Attachment '{fileName}' content cannot be empty."
                );
            }

            var encoded = attachment.ContentBase64.Trim();
            if (encoded.Length > MaxEncodedCharsPerFile)
            {
                throw WorkflowErrors.InvalidChatAttachment(
                    $"Attachment '{fileName}' exceeds the 5 MB per-file size limit."
                );
            }

            byte[] decoded;
            try
            {
                decoded = Convert.FromBase64String(encoded);
            }
            catch (FormatException)
            {
                throw WorkflowErrors.InvalidChatAttachment(
                    $"Attachment '{fileName}' does not contain valid base64 data."
                );
            }

            if (decoded.Length == 0)
            {
                throw WorkflowErrors.InvalidChatAttachment($"Attachment '{fileName}' is empty.");
            }

            if (decoded.Length > MaxAttachmentBytes)
            {
                throw WorkflowErrors.InvalidChatAttachment(
                    $"Attachment '{fileName}' exceeds the 5 MB per-file size limit."
                );
            }

            totalBytes += decoded.Length;
            if (totalBytes > MaxTotalAttachmentBytes)
            {
                throw WorkflowErrors.InvalidChatAttachment(
                    "Total attachment size exceeds the 10 MB per-message limit."
                );
            }

            mapped.Add(new RagChatAttachment(fileName, contentType, encoded));
        }

        return mapped;
    }

    public static async Task<SendChatMessageResultDto> RunAsync(
        Conversation conversation,
        Guid userId,
        ChatMessage userMessage,
        RagQueryRequest ragRequest,
        bool updateTitleWhenNew,
        IChatMessageRepository chatMessageRepository,
        IRagQueryClient ragQueryClient,
        AiCreditChargeService aiCreditChargeService,
        IUnitOfWork unitOfWork,
        TimeProvider timeProvider,
        CancellationToken ct,
        ChatMessage? clarifiedTarget = null,
        Guid? rootQuestionId = null,
        IReadOnlyList<string>? priorClarificationPrompts = null,
        IReadOnlyList<string>? priorUserClarifications = null,
        IReadOnlyCollection<Guid>? threadQuestionIds = null,
        Func<string, CancellationToken, Task>? onStage = null,
        bool temporary = false,
        IChatActivity? activity = null
    )
    {
        var now = timeProvider.GetUtcNow();
        var note = temporary
            ? "Temporary AI chat"
            : $"AI chat question in conversation {conversation.Id}";
        AiCreditReservation? reservation = null;
        var committed = false;
        try
        {
            reservation = await aiCreditChargeService.ReserveAsync(
                userId,
                AiChargeKind.Chat,
                note,
                now,
                ct,
                allowFreeQuota: true
            );

            var ragResponse = onStage is null
                ? await ragQueryClient.QueryAsync(ragRequest, ct)
                : await ExecuteStreamingQueryAsync(ragQueryClient, ragRequest, onStage, ct);

            var settledAt = timeProvider.GetUtcNow();
            var effectiveRootId = rootQuestionId ?? userMessage.Id;
            var effectivePeriodStart = ragResponse.PeriodStart ?? ragRequest.PeriodStart;
            var effectivePeriodEnd = ragResponse.PeriodEnd ?? ragRequest.PeriodEnd;

            ChatMessage aiMessage;
            IReadOnlyList<CitationDto>? responseCitations = ragResponse.Citations;

            if (ragResponse.AnswerStatus == ChatMessageAnswerStatus.NeedClarification)
            {
                var nextRound = clarifiedTarget is null
                    ? 1
                    : Math.Max(clarifiedTarget.ClarificationRound, 1) + 1;

                if (nextRound > ChatMessage.MaxClarificationRounds)
                {
                    var missingSummary = ChatMessage.BuildMissingInformationSummary(
                        ragRequest.Query,
                        priorClarificationPrompts ?? [],
                        priorUserClarifications ?? [],
                        ragResponse.Content
                    );
                    aiMessage = ChatMessage.CreateInsufficientInformationMessage(
                        conversation.Id,
                        effectiveRootId,
                        ChatMessage.MaxClarificationRounds,
                        ChatMessageClosureReason.ClarificationLimitReached,
                        missingSummary,
                        effectivePeriodStart,
                        effectivePeriodEnd,
                        settledAt
                    );
                    responseCitations = [];
                }
                else
                {
                    aiMessage = ChatMessage.CreateAiMessage(
                        conversation.Id,
                        ragResponse.Content,
                        ragResponse.ScopeResult,
                        ChatMessageAnswerStatus.NeedClarification,
                        effectivePeriodStart,
                        effectivePeriodEnd,
                        citations: null,
                        settledAt,
                        clarificationRound: nextRound,
                        clarificationDeadline: settledAt.Add(ChatMessage.ClarificationWindow),
                        rootQuestionId: effectiveRootId
                    );
                    responseCitations = [];
                }
            }
            else
            {
                var citationsJson =
                    ragResponse.Citations.Count > 0
                        ? JsonSerializer.Serialize(ragResponse.Citations)
                        : null;
                var completedRound = clarifiedTarget is null
                    ? 0
                    : Math.Max(clarifiedTarget.ClarificationRound, 1);

                aiMessage = ChatMessage.CreateAiMessage(
                    conversation.Id,
                    ragResponse.Content,
                    ragResponse.ScopeResult,
                    ragResponse.AnswerStatus,
                    effectivePeriodStart,
                    effectivePeriodEnd,
                    citationsJson,
                    settledAt,
                    clarificationRound: completedRound,
                    clarificationDeadline: null,
                    rootQuestionId: effectiveRootId
                );
            }

            await using var tx = await unitOfWork.BeginTransactionAsync(ct);
            clarifiedTarget?.MarkClarificationResolved(settledAt);
            if (!temporary)
            {
                await chatMessageRepository.AddAsync(userMessage, ct);
                await chatMessageRepository.AddAsync(aiMessage, ct);
                activity?.Completed(
                    userId,
                    userMessage,
                    aiMessage,
                    ragRequest.Attachments?.Count ?? 0
                );
            }

            if (updateTitleWhenNew && conversation.Title == "New Conversation")
            {
                var autoTitle =
                    userMessage.Content.Length > 60
                        ? userMessage.Content[..57] + "..."
                        : userMessage.Content;
                conversation.UpdateTitle(autoTitle, settledAt);
            }
            else
            {
                conversation.Touch(settledAt);
            }

            if (aiMessage.AnswerStatus == ChatMessageAnswerStatus.Answered)
            {
                await aiCreditChargeService.RecordCapturedUsageAsync(
                    reservation,
                    userId,
                    temporary ? null : conversation.Id,
                    temporary ? null : userMessage.Id,
                    settledAt,
                    ct
                );
                await unitOfWork.SaveChangesAsync(ct);
                await aiCreditChargeService.CaptureHeldCreditAsync(
                    reservation,
                    documentVersionId: null,
                    note,
                    ct
                );
            }
            else
            {
                await aiCreditChargeService.RecordRefundedCreditUsageAsync(
                    reservation,
                    userId,
                    temporary ? null : conversation.Id,
                    temporary ? null : userMessage.Id,
                    settledAt,
                    ct
                );
                if (
                    aiMessage.AnswerStatus == ChatMessageAnswerStatus.InsufficientInformation
                    && threadQuestionIds is { Count: > 0 }
                )
                {
                    await aiCreditChargeService.ReleaseReservedUsagesForQuestionAsync(
                        threadQuestionIds,
                        $"AI chat {aiMessage.AnswerStatus} ({aiMessage.ClosureReason})",
                        settledAt,
                        ct
                    );
                }

                await unitOfWork.SaveChangesAsync(ct);
                await aiCreditChargeService.ReleaseHeldCreditAsync(
                    reservation,
                    $"AI chat {aiMessage.AnswerStatus}",
                    ct
                );
            }

            await tx.CommitAsync(ct);
            committed = true;

            IReadOnlyList<SuggestedActionDto> suggestedActions;
            if (aiMessage.AnswerStatus == ChatMessageAnswerStatus.InsufficientInformation)
            {
                var metadata = new Dictionary<string, JsonElement>
                {
                    ["reason"] = JsonSerializer.SerializeToElement("insufficient_information"),
                };
                suggestedActions =
                [
                    new SuggestedActionDto("CONTACT_EXPERT", "Liên hệ Chuyên gia tư vấn", metadata),
                ];
            }
            else
            {
                suggestedActions = ragResponse.SuggestedActions ?? [];
            }

            var userDto = new ChatMessageDto(
                userMessage.Id,
                userMessage.ConversationId,
                userMessage.Sender,
                userMessage.Content,
                userMessage.PeriodStart,
                userMessage.PeriodEnd,
                null,
                null,
                null,
                userMessage.CreatedAt,
                userMessage.ClarificationRound,
                userMessage.ClarificationDeadline,
                userMessage.ClosureReason,
                userMessage.MissingInformationSummary
            );

            var aiDto = new ChatMessageDto(
                aiMessage.Id,
                aiMessage.ConversationId,
                aiMessage.Sender,
                aiMessage.Content,
                aiMessage.PeriodStart,
                aiMessage.PeriodEnd,
                aiMessage.ScopeResult,
                aiMessage.AnswerStatus,
                responseCitations,
                aiMessage.CreatedAt,
                aiMessage.ClarificationRound,
                aiMessage.ClarificationDeadline,
                aiMessage.ClosureReason,
                aiMessage.MissingInformationSummary,
                suggestedActions
            );

            return new SendChatMessageResultDto(userDto, aiDto, suggestedActions);
        }
        catch (Exception error) when (!committed)
        {
            if (reservation != null)
                await aiCreditChargeService.ReleaseOnErrorAsync(reservation, "AI chat failed");
            if (!temporary && activity != null)
            {
                await activity.FailedAsync(
                    userId,
                    userMessage,
                    ragRequest.Attachments?.Count ?? 0,
                    error is OperationCanceledException
                );
            }
            throw;
        }
    }

    private static async Task<RagQueryResponse> ExecuteStreamingQueryAsync(
        IRagQueryClient ragQueryClient,
        RagQueryRequest ragRequest,
        Func<string, CancellationToken, Task> onStage,
        CancellationToken ct
    )
    {
        RagQueryResponse? finalResponse = null;

        await foreach (var ev in ragQueryClient.QueryStreamAsync(ragRequest, ct))
        {
            if (ev.EventType == "stage" && !string.IsNullOrWhiteSpace(ev.Stage))
            {
                await onStage(ev.Stage, ct);
            }
            else if (ev.EventType == "result" && ev.Result is not null)
            {
                finalResponse = ev.Result;
            }
            else if (ev.EventType == "error")
            {
                if (ev.ErrorStatus is 400 or 413 or 422)
                {
                    var detail = string.IsNullOrWhiteSpace(ev.ErrorMessage)
                        ? "Invalid chat attachment."
                        : ev.ErrorMessage;
                    throw WorkflowErrors.InvalidChatAttachment(detail);
                }

                throw WorkflowErrors.RagQueryFailed();
            }
        }

        if (finalResponse is null)
        {
            throw WorkflowErrors.RagQueryFailed();
        }

        return finalResponse;
    }
}
