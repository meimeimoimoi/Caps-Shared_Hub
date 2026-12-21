using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using Caps.Common.Application;

namespace Caps.RagQuery.Dtos;

public static class RagQueryDtos
{
    /// <summary>
    /// Single conversation history turn forwarded from the Workflow service.
    /// </summary>
    public sealed record ChatHistoryTurnDto(
        [Required(ErrorMessage = "Role is required.")]
        [RegularExpression(
            "^(user|assistant)$",
            ErrorMessage = "Role must be 'user' or 'assistant'."
        )]
            string Role,
        [Required(ErrorMessage = "Content is required.")]
        [MaxLength(6000, ErrorMessage = "Content cannot exceed 6000 characters.")]
            string Content,
        [MaxLength(32)] string? PeriodStart = null,
        [MaxLength(32)] string? PeriodEnd = null
    );

    /// <summary>
    /// Optional default business tax profile context forwarded from the Workflow service.
    /// </summary>
    public sealed record BusinessContextDto(
        [MaxLength(32)] string? DefaultPeriodStart = null,
        [MaxLength(32)] string? DefaultPeriodEnd = null,
        [MaxLength(32)] string? RevenueTier = null,
        [MaxLength(200)] string? BusinessSector = null
    );

    /// <summary>
    /// Ephemeral file attachment forwarded from the Workflow service.
    /// </summary>
    public sealed record RagChatAttachmentDto(
        [Required, MaxLength(255)] string FileName,
        [MaxLength(128)] string? ContentType,
        [Required, MaxLength(ChatAttachmentLimits.MaxEncodedChars)] string ContentBase64
    );

    /// <summary>
    /// Request received from the Workflow service.
    /// </summary>
    public sealed record RagQueryRequest(
        [Required(ErrorMessage = "Question is required.")] string Question,
        string? UserTaxPeriod = null,
        [MaxLength(24, ErrorMessage = "History cannot exceed 24 turns.")]
            IReadOnlyList<ChatHistoryTurnDto>? History = null,
        BusinessContextDto? BusinessContext = null,
        [MaxLength(
            ChatAttachmentLimits.MaxFiles,
            ErrorMessage = "Attachments cannot exceed 3 files."
        )]
            IReadOnlyList<RagChatAttachmentDto>? Attachments = null
    ) : IValidatableObject
    {
        public IEnumerable<ValidationResult> Validate(ValidationContext validationContext) =>
            ChatAttachmentLimits.Validate(Attachments?.Select(file => file?.ContentBase64));
    }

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
