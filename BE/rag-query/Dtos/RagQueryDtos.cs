using System.ComponentModel.DataAnnotations;
using System.Text.Json;

namespace Caps.RagQuery.Dtos;

public static class RagQueryDtos
{
    /// <summary>
    /// Single conversation history turn forwarded from the Workflow service.
    /// </summary>
    public sealed record ChatHistoryTurnDto(
        [property: Required(ErrorMessage = "Role is required.")]
        [property: RegularExpression(
            "^(user|assistant)$",
            ErrorMessage = "Role must be 'user' or 'assistant'."
        )]
            string Role,
        [property: Required(ErrorMessage = "Content is required.")]
        [property: MaxLength(6000, ErrorMessage = "Content cannot exceed 6000 characters.")]
            string Content,
        [property: MaxLength(32)] string? PeriodStart = null,
        [property: MaxLength(32)] string? PeriodEnd = null
    );

    /// <summary>
    /// Optional default business tax profile context forwarded from the Workflow service.
    /// </summary>
    public sealed record BusinessContextDto(
        [property: MaxLength(32)] string? DefaultPeriodStart = null,
        [property: MaxLength(32)] string? DefaultPeriodEnd = null,
        [property: MaxLength(32)] string? RevenueTier = null,
        [property: MaxLength(200)] string? BusinessSector = null
    );

    /// <summary>
    /// Ephemeral file attachment forwarded from the Workflow service.
    /// </summary>
    public sealed record RagChatAttachmentDto(
        [property: Required, MaxLength(255)] string FileName,
        [property: MaxLength(128)] string? ContentType,
        [property: Required] string ContentBase64
    );

    /// <summary>
    /// Request received from the Workflow service.
    /// </summary>
    public sealed record RagQueryRequest(
        [property: Required(ErrorMessage = "Question is required.")] string Question,
        string? UserTaxPeriod = null,
        [property: MaxLength(10, ErrorMessage = "History cannot exceed 10 turns.")]
            IReadOnlyList<ChatHistoryTurnDto>? History = null,
        BusinessContextDto? BusinessContext = null,
        [property: MaxLength(3, ErrorMessage = "Attachments cannot exceed 3 files.")]
            IReadOnlyList<RagChatAttachmentDto>? Attachments = null
    );

    /// <summary>
    /// Citation details exposed to the Workflow service.
    /// </summary>
    public sealed record CitationDto(
        string? Article,
        string? Clause,
        string? Point,
        string DocNumber,
        string DocTitle,
        string? Text,
        string? EffectiveFrom,
        string? EffectiveTo
    );

    /// <summary>
    /// Proactive next-step action exposed to the Workflow service.
    /// </summary>
    public sealed record SuggestedActionDto(
        string Type,
        string Label,
        IReadOnlyDictionary<string, JsonElement>? Metadata = null
    );

    /// <summary>
    /// Unified response returned to the Workflow service.
    /// </summary>
    public sealed record RagQueryResponse(
        string ScopeResult,
        string AnswerStatus,
        string? PeriodStart,
        string? PeriodEnd,
        string Answer,
        IReadOnlyList<CitationDto> Citations,
        IReadOnlyList<SuggestedActionDto>? SuggestedActions = null
    );

    /// <summary>
    /// Server-Sent Event item streamed from the Python AI service.
    /// </summary>
    public sealed record RagStreamEventDto(
        string EventType,
        string? Stage = null,
        RagQueryResponse? Result = null,
        string? ErrorMessage = null,
        int? ErrorStatus = null
    );
}
