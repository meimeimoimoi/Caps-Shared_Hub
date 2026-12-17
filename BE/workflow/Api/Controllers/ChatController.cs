using System.Text.Json;
using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Common.Security;
using Caps.Workflow.Application.DTOs.Responses;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc;
using static Caps.Workflow.Api.DTOs.Requests.AiChatRequests;
using static Caps.Workflow.Application.AiChat.DTOs.ChatDtos;
using static Caps.Workflow.Application.Features.AiChat.ClarifyChatMessage;
using static Caps.Workflow.Application.Features.AiChat.CreateConversation;
using static Caps.Workflow.Application.Features.AiChat.DeleteAllConversations;
using static Caps.Workflow.Application.Features.AiChat.DeleteConversation;
using static Caps.Workflow.Application.Features.AiChat.GetConversationMessages;
using static Caps.Workflow.Application.Features.AiChat.GetMessageCitations;
using static Caps.Workflow.Application.Features.AiChat.GetUserTaxProfile;
using static Caps.Workflow.Application.Features.AiChat.ListConversations;
using static Caps.Workflow.Application.Features.AiChat.ReportChatAnswer;
using static Caps.Workflow.Application.Features.AiChat.SendChatMessage;
using static Caps.Workflow.Application.Features.AiChat.TransferConversationDraft;
using static Caps.Workflow.Application.Features.AiChat.UpsertUserTaxProfile;

namespace Caps.Workflow.Api.Controllers;

/// <summary>
/// Endpoints for user AI legal chat conversations, message history, citations, and draft transfer.
/// </summary>
[Route("api/v1/chat")]
[ApiController]
[RequirePermission(Permission.BusinessRead)]
public sealed class ChatController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Gets the current user's default business tax profile for AI chat context.</summary>
    /// <remarks>Returns an empty profile object when no business tax profile has been saved yet.</remarks>
    /// <response code="200">The user's saved default business tax profile.</response>
    [RequireSessionCheck]
    [HttpGet("profile")]
    [ProducesResponseType(typeof(ApiResponse<UserTaxProfileDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetProfile(
        [FromServices] IQueryHandler<GetUserTaxProfileQuery, UserTaxProfileDto> handler,
        CancellationToken ct
    )
    {
        var query = new GetUserTaxProfileQuery(UserId);
        var profile = await handler.HandleAsync(query, ct);

        return Ok(ApiResponse<UserTaxProfileDto>.Ok(profile));
    }

    /// <summary>Creates or updates the current user's default business tax profile for AI chat context.</summary>
    /// <remarks>Validates period bounds, revenue tier (<c>UNDER_3B</c>, <c>FROM_3B_TO_50B</c>, <c>OVER_50B</c>), and business sector length.</remarks>
    /// <response code="200">The updated default business tax profile.</response>
    /// <response code="400">WORKFLOW_TAX_PROFILE_INVALID_PERIOD, WORKFLOW_TAX_PROFILE_INVALID_REVENUE_TIER, or WORKFLOW_TAX_PROFILE_SECTOR_TOO_LONG when input is invalid.</response>
    [HttpPut("profile")]
    [RequirePermission(Permission.BusinessWrite)]
    [ProducesResponseType(typeof(ApiResponse<UserTaxProfileDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> UpsertProfile(
        [FromBody] UpsertUserTaxProfileRequest request,
        [FromServices] ICommandHandler<UpsertUserTaxProfileCommand, UserTaxProfileDto> handler,
        CancellationToken ct
    )
    {
        var command = new UpsertUserTaxProfileCommand(
            UserId,
            request.DefaultPeriodStart,
            request.DefaultPeriodEnd,
            request.RevenueTier,
            request.BusinessSector
        );
        var profile = await handler.HandleAsync(command, ct);

        return Ok(ApiResponse<UserTaxProfileDto>.Ok(profile));
    }

    /// <summary>Creates a new AI chat conversation for the current user.</summary>
    /// <remarks>Initializes a conversation workspace with an optional custom title.</remarks>
    /// <response code="200">The newly created conversation.</response>
    [HttpPost("conversations")]
    [RequirePermission(Permission.BusinessWrite)]
    [ProducesResponseType(typeof(ApiResponse<ConversationDetailDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> CreateConversation(
        [FromBody] CreateConversationRequest request,
        [FromServices] ICommandHandler<CreateConversationCommand, ConversationDetailDto> handler,
        CancellationToken ct
    )
    {
        var command = new CreateConversationCommand(UserId, request.Title);
        var session = await handler.HandleAsync(command, ct);

        return Ok(ApiResponse<ConversationDetailDto>.Ok(session));
    }

    /// <summary>Lists the current user's AI chat conversations ordered by most recently updated.</summary>
    /// <remarks>Returns conversation summaries for the sidebar history.</remarks>
    /// <response code="200">The user's conversation list.</response>
    [RequireSessionCheck]
    [HttpGet("conversations")]
    [ProducesResponseType(
        typeof(ApiResponse<IReadOnlyList<ConversationsSummaryDto>>),
        StatusCodes.Status200OK
    )]
    public async Task<IActionResult> ListConversations(
        [FromServices]
            IQueryHandler<ListConversationsQuery, IReadOnlyList<ConversationsSummaryDto>> handler,
        CancellationToken ct
    )
    {
        var query = new ListConversationsQuery(UserId);
        var conversations = await handler.HandleAsync(query, ct);

        return Ok(ApiResponse<IReadOnlyList<ConversationsSummaryDto>>.Ok(conversations));
    }

    /// <summary>Deletes one of the current user's AI chat conversations from history.</summary>
    /// <remarks>Hard-deletes the conversation and its messages; AI usage records are kept for billing but no longer point at the chat.</remarks>
    /// <response code="204">The conversation was deleted.</response>
    /// <response code="404">WORKFLOW_CONVERSATION_NOT_FOUND when it does not exist or belongs to another user.</response>
    [HttpDelete("conversations/{id:guid}")]
    [RequirePermission(Permission.BusinessWrite)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> DeleteConversation(
        [FromRoute] Guid id,
        [FromServices] ICommandHandler<DeleteConversationCommand> handler,
        CancellationToken ct
    )
    {
        var command = new DeleteConversationCommand(id, UserId);
        await handler.HandleAsync(command, ct);

        return NoContent();
    }

    /// <summary>Deletes all of the current user's AI chat conversations.</summary>
    /// <remarks>Hard-deletes every conversation and message in one transaction; AI usage records are kept for billing but no longer point at the chats. Returns the number of conversations deleted.</remarks>
    /// <response code="200">How many conversations were deleted (0 when the history was already empty).</response>
    [HttpDelete("conversations")]
    [RequirePermission(Permission.BusinessWrite)]
    [ProducesResponseType(typeof(ApiResponse<int>), StatusCodes.Status200OK)]
    public async Task<IActionResult> DeleteAllConversations(
        [FromServices] ICommandHandler<DeleteAllConversationsCommand, int> handler,
        CancellationToken ct
    )
    {
        var command = new DeleteAllConversationsCommand(UserId);
        var deleted = await handler.HandleAsync(command, ct);

        return Ok(ApiResponse<int>.Ok(deleted));
    }

    /// <summary>Loads the chronological message history of a conversation.</summary>
    /// <remarks>Uses index <c>(conversation_id, created_at)</c> to return messages in ascending order.</remarks>
    /// <response code="200">The messages in the conversation.</response>
    /// <response code="403">The conversation belongs to another user.</response>
    /// <response code="404">Conversation not found.</response>
    [RequireSessionCheck]
    [HttpGet("conversations/{id:guid}/messages")]
    [ProducesResponseType(
        typeof(ApiResponse<IReadOnlyList<ChatMessageDto>>),
        StatusCodes.Status200OK
    )]
    public async Task<IActionResult> GetConversationMessages(
        [FromRoute] Guid id,
        [FromServices]
            IQueryHandler<GetConversationMessagesQuery, IReadOnlyList<ChatMessageDto>> handler,
        CancellationToken ct
    )
    {
        var query = new GetConversationMessagesQuery(id, UserId);
        var messages = await handler.HandleAsync(query, ct);

        return Ok(ApiResponse<IReadOnlyList<ChatMessageDto>>.Ok(messages));
    }

    /// <summary>Sends a question in a conversation and returns the AI response with legal citations.</summary>
    /// <remarks>Applies configured AI billing (free mode, optional initial free chat quota, or wallet credits), queries RAG, and records usage.</remarks>
    /// <response code="200">The persisted user message and AI answer.</response>
    /// <response code="400">WORKFLOW_INVALID_CHAT_ATTACHMENT when attachment validation fails.</response>
    /// <response code="403">The conversation belongs to another user.</response>
    /// <response code="404">Conversation not found.</response>
    /// <response code="409">INSUFFICIENT_CREDITS when AI billing is enabled and wallet balance is too low.</response>
    [HttpPost("conversations/{id:guid}/messages")]
    [RequestSizeLimit(ChatAttachmentLimits.MaxRequestBytes)]
    [RequirePermission(Permission.BusinessWrite)]
    [RequireSessionCheck]
    [ProducesResponseType(typeof(ApiResponse<SendChatMessageResultDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> SendChatMessage(
        [FromRoute] Guid id,
        [FromBody] SendChatMessageRequest request,
        [FromServices] ICommandHandler<SendChatMessageCommand, SendChatMessageResultDto> handler,
        CancellationToken ct
    )
    {
        var command = new SendChatMessageCommand(
            id,
            UserId,
            request.Content,
            request.PeriodStart,
            request.PeriodEnd,
            Attachments: MapAttachments(request.Attachments)
        );
        var result = await handler.HandleAsync(command, ct);

        return Ok(ApiResponse<SendChatMessageResultDto>.Ok(result));
    }

    private static readonly JsonSerializerOptions SseJsonOptions = new(JsonSerializerDefaults.Web);

    /// <summary>Streams live AI pipeline stages and the final persisted response over Server-Sent Events.</summary>
    /// <remarks>Emits stage events while the RAG pipeline executes and writes the final result only after guardrails pass and credits/messages settle.</remarks>
    /// <response code="200">An SSE stream of stage events followed by the final result or error event.</response>
    /// <response code="403">The conversation belongs to another user.</response>
    /// <response code="404">Conversation not found.</response>
    /// <response code="409">INSUFFICIENT_CREDITS when AI billing is enabled and wallet balance is too low.</response>
    [HttpPost("conversations/{id:guid}/messages/stream")]
    [RequestSizeLimit(ChatAttachmentLimits.MaxRequestBytes)]
    [RequirePermission(Permission.BusinessWrite)]
    [RequireSessionCheck]
    [Produces("text/event-stream")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public async Task StreamChatMessage(
        [FromRoute] Guid id,
        [FromBody] SendChatMessageRequest request,
        [FromServices] ICommandHandler<SendChatMessageCommand, SendChatMessageResultDto> handler,
        CancellationToken ct
    )
    {
        var headersStarted = false;

        void EnsureSseHeaders()
        {
            if (headersStarted)
            {
                return;
            }

            headersStarted = true;
            HttpContext.Features.Get<IHttpResponseBodyFeature>()?.DisableBuffering();
            Response.Headers.ContentType = "text/event-stream; charset=utf-8";
            Response.Headers.CacheControl = "no-cache";
            Response.Headers["X-Accel-Buffering"] = "no";
        }

        async Task WriteSseEventAsync(string eventName, object payload, CancellationToken token)
        {
            EnsureSseHeaders();
            var json = JsonSerializer.Serialize(payload, SseJsonOptions);
            await Response.WriteAsync($"event: {eventName}\ndata: {json}\n\n", token);
            await Response.Body.FlushAsync(token);
        }

        try
        {
            var command = new SendChatMessageCommand(
                id,
                UserId,
                request.Content,
                request.PeriodStart,
                request.PeriodEnd,
                OnStage: (stage, token) => WriteSseEventAsync("stage", new { stage }, token),
                Attachments: MapAttachments(request.Attachments)
            );
            var result = await handler.HandleAsync(command, ct);
            await WriteSseEventAsync(
                "result",
                ApiResponse<SendChatMessageResultDto>.Ok(result),
                ct
            );
        }
        catch (AppException ex) when (Response.HasStarted)
        {
            await WriteSseEventAsync(
                "error",
                new
                {
                    code = ex.Code,
                    message = ex.Message,
                    status = ApiErrors.StatusCodeOf(ex.Type),
                },
                CancellationToken.None
            );
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            // Client disconnected.
        }
        catch (Exception) when (Response.HasStarted)
        {
            await WriteSseEventAsync(
                "error",
                new { code = "AI_STREAM_FAILED", message = "AI chat streaming failed." },
                CancellationToken.None
            );
        }
    }

    /// <summary>Submits a clarification response for an AI message that requested more context.</summary>
    /// <remarks>Enforces a 24-hour response window per prompt and a maximum of 2 clarification rounds per question; exceeding the limit closes the question as INSUFFICIENT_INFORMATION.</remarks>
    /// <response code="200">The clarification message and new AI answer (or INSUFFICIENT_INFORMATION closure after round 2).</response>
    /// <response code="400">The target message is not an active AI message awaiting clarification.</response>
    /// <response code="404">Target message or conversation not found.</response>
    /// <response code="409">INSUFFICIENT_CREDITS when AI billing is enabled and wallet balance is too low.</response>
    /// <response code="422">WORKFLOW_CLARIFICATION_EXPIRED when the 24-hour clarification deadline has passed.</response>
    [HttpPost("messages/{id:guid}/clarify")]
    [RequestSizeLimit(ChatAttachmentLimits.MaxRequestBytes)]
    [RequirePermission(Permission.BusinessWrite)]
    [RequireSessionCheck]
    [ProducesResponseType(typeof(ApiResponse<SendChatMessageResultDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> ClarifyMessage(
        [FromRoute] Guid id,
        [FromBody] ClarifyChatMessageRequest request,
        [FromServices] ICommandHandler<ClarifyChatMessageCommand, SendChatMessageResultDto> handler,
        CancellationToken ct
    )
    {
        var command = new ClarifyChatMessageCommand(
            id,
            UserId,
            request.ClarificationText,
            request.PeriodStart,
            request.PeriodEnd,
            MapAttachments(request.Attachments)
        );
        var result = await handler.HandleAsync(command, ct);

        return Ok(ApiResponse<SendChatMessageResultDto>.Ok(result));
    }

    private static List<ChatAttachmentInputDto>? MapAttachments(
        IReadOnlyList<ChatAttachmentRequest>? attachments
    )
    {
        if (attachments is not { Count: > 0 })
        {
            return null;
        }

        return attachments
            .Select(a => new ChatAttachmentInputDto(a.FileName, a.ContentType, a.ContentBase64))
            .ToList();
    }

    /// <summary>Returns detailed legal citations referenced by a specific chat message.</summary>
    /// <remarks>Includes document number, title, article, clause, point, and effective dates.</remarks>
    /// <response code="200">The citations attached to the message.</response>
    /// <response code="404">Message or conversation not found.</response>
    [RequireSessionCheck]
    [HttpGet("messages/{id:guid}/citations")]
    [ProducesResponseType(typeof(ApiResponse<IReadOnlyList<CitationDto>>), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetMessageCitations(
        [FromRoute] Guid id,
        [FromServices] IQueryHandler<GetMessageCitationsQuery, IReadOnlyList<CitationDto>> handler,
        CancellationToken ct
    )
    {
        var query = new GetMessageCitationsQuery(id, UserId);
        var citations = await handler.HandleAsync(query, ct);

        return Ok(ApiResponse<IReadOnlyList<CitationDto>>.Ok(citations));
    }

    /// <summary>Reports that an AI answer in the user's conversation is wrong, for system admins to check.</summary>
    /// <remarks>
    /// Reason is one of OUTDATED_LAW, CITATION_MISMATCH, NO_BASIS, WRONG_FIGURE, OFF_TOPIC, CONTRADICTION or OTHER
    /// (OTHER needs reasonNote). citationIndex (zero-based) points at the wrong citation, quotedText at the wrong
    /// passage. The answer and the three turns before it are stored with the report, so deleting the chat later
    /// does not lose them.
    /// </remarks>
    /// <response code="200">The stored report.</response>
    /// <response code="400">WORKFLOW_CHAT_REPORT_NOT_AI_ANSWER, WORKFLOW_CHAT_REPORT_REASON_INVALID, WORKFLOW_CHAT_REPORT_NOTE_REQUIRED, WORKFLOW_CHAT_REPORT_CITATION_INVALID or WORKFLOW_CHAT_REPORT_TEXT_TOO_LONG.</response>
    /// <response code="403">WORKFLOW_CONVERSATION_ACCESS_DENIED when the message is in another user's chat.</response>
    /// <response code="404">WORKFLOW_MESSAGE_NOT_FOUND.</response>
    /// <response code="409">WORKFLOW_CHAT_ANSWER_ALREADY_REPORTED.</response>
    [HttpPost("messages/{id:guid}/reports")]
    [RequirePermission(Permission.BusinessWrite)]
    [ProducesResponseType(typeof(ApiResponse<ChatAnswerReportSummary>), StatusCodes.Status200OK)]
    public async Task<IActionResult> ReportAnswer(
        [FromRoute] Guid id,
        [FromBody] ReportChatAnswerRequest request,
        [FromServices] ICommandHandler<ReportChatAnswerCommand, ChatAnswerReportSummary> handler,
        CancellationToken ct
    )
    {
        var command = new ReportChatAnswerCommand(
            UserId,
            id,
            request.Reason,
            request.ReasonNote,
            request.CitationIndex,
            request.QuotedText,
            request.SuggestedSource
        );
        var report = await handler.HandleAsync(command, ct);

        return Ok(ApiResponse<ChatAnswerReportSummary>.Ok(report));
    }

    /// <summary>Extracts conversation context and citations to prefill a new document draft form.</summary>
    /// <remarks>Uses the specified AI message or the latest answered AI message in the conversation.</remarks>
    /// <response code="200">Draft initialization payload with extracted facts and citations.</response>
    /// <response code="404">Conversation or answerable message not found.</response>
    [HttpPost("conversations/{id:guid}/transfer-draft")]
    [ProducesResponseType(typeof(ApiResponse<TransferDraftResponseDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> TransferDraft(
        [FromRoute] Guid id,
        [FromBody] TransferDraftRequest? request,
        [FromServices]
            ICommandHandler<TransferConversationDraftCommand, TransferDraftResponseDto> handler,
        CancellationToken ct
    )
    {
        var command = new TransferConversationDraftCommand(id, UserId, request?.MessageId);
        var draftContext = await handler.HandleAsync(command, ct);

        return Ok(ApiResponse<TransferDraftResponseDto>.Ok(draftContext));
    }
}
