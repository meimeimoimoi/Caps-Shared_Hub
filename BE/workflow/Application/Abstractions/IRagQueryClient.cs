using System.Runtime.CompilerServices;
using static Caps.Workflow.Application.AiChat.DTOs.ChatDtos;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>A prior conversation turn passed to the internal RAG service for multi-turn rewriting.</summary>
public sealed record RagHistoryTurn(
    string Role,
    string Content,
    DateOnly? PeriodStart = null,
    DateOnly? PeriodEnd = null
);

/// <summary>Default business tax profile context attached to a RAG query.</summary>
public sealed record RagBusinessContext(
    DateOnly? DefaultPeriodStart = null,
    DateOnly? DefaultPeriodEnd = null,
    string? RevenueTier = null,
    string? BusinessSector = null
);

/// <summary>Ephemeral chat attachment forwarded to the internal RAG service.</summary>
public sealed record RagChatAttachment(string FileName, string? ContentType, string ContentBase64);

/// <summary>Request payload for querying the internal RAG service.</summary>
public sealed record RagQueryRequest(
    Guid ConversationId,
    string Query,
    string? Clarification,
    DateOnly? PeriodStart,
    DateOnly? PeriodEnd,
    IReadOnlyList<RagHistoryTurn>? History = null,
    RagBusinessContext? BusinessContext = null,
    IReadOnlyList<RagChatAttachment>? Attachments = null
);

/// <summary>Response returned by the internal RAG service.</summary>
public sealed record RagQueryResponse(
    string Content,
    string ScopeResult,
    string AnswerStatus,
    DateOnly? PeriodStart,
    DateOnly? PeriodEnd,
    List<CitationDto> Citations,
    IReadOnlyList<SuggestedActionDto>? SuggestedActions = null
);

/// <summary>Server-Sent Event emitted while streaming a RAG query.</summary>
public sealed record RagStreamEvent(
    string EventType,
    string? Stage = null,
    RagQueryResponse? Result = null,
    string? ErrorMessage = null,
    int? ErrorStatus = null
);

/// <summary>Client interface for querying the internal RAG service.</summary>
public interface IRagQueryClient
{
    Task<RagQueryResponse> QueryAsync(RagQueryRequest request, CancellationToken ct = default);

    async IAsyncEnumerable<RagStreamEvent> QueryStreamAsync(
        RagQueryRequest request,
        [EnumeratorCancellation] CancellationToken ct = default
    )
    {
        var response = await QueryAsync(request, ct);
        yield return new RagStreamEvent("result", Result: response);
    }
}
