using System.Text.Json;
using System.Text.Json.Serialization;

namespace Caps.RagQuery.Dtos;

public static class PythonAiDtos
{
    /// <summary>
    /// Single conversation history turn forwarded to the Python AI service (snake_case).
    /// </summary>
    public sealed record PythonHistoryTurnDto(
        [property: JsonPropertyName("role")] string Role,
        [property: JsonPropertyName("content")] string Content,
        [property: JsonPropertyName("period_start")] string? PeriodStart = null,
        [property: JsonPropertyName("period_end")] string? PeriodEnd = null
    );

    /// <summary>
    /// Business tax profile context forwarded to the Python AI service (snake_case).
    /// </summary>
    public sealed record PythonBusinessContextDto(
        [property: JsonPropertyName("default_period_start")]
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
            string? DefaultPeriodStart = null,
        [property: JsonPropertyName("default_period_end")]
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
            string? DefaultPeriodEnd = null,
        [property: JsonPropertyName("revenue_tier")]
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
            string? RevenueTier = null,
        [property: JsonPropertyName("business_sector")]
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
            string? BusinessSector = null
    );

    public sealed record PythonScopeRequest(
        [property: JsonPropertyName("question")] string Question,
        [property: JsonPropertyName("user_tax_period")] string? UserTaxPeriod,
        [property: JsonPropertyName("history")] IReadOnlyList<PythonHistoryTurnDto>? History
    );

    public sealed record PythonScopeResponse(
        [property: JsonRequired] PythonQueryResponse? Answer,
        [property: JsonPropertyName("reader_question")] string? ReaderQuestion = null
    );

    /// <summary>
    /// Payload sent to the Python AI service (snake_case).
    /// </summary>
    public sealed record PythonQueryRequest(
        [property: JsonPropertyName("question")] string Question,
        [property: JsonPropertyName("user_tax_period")] string? UserTaxPeriod,
        [property: JsonPropertyName("history")]
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
            IReadOnlyList<PythonHistoryTurnDto>? History = null,
        [property: JsonPropertyName("attachment_excerpt")]
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
            string? AttachmentExcerpt = null,
        [property: JsonPropertyName("has_attachments")]
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
            bool HasAttachments = false
    );

    /// <summary>
    /// Citation item returned by the Python AI service.
    /// </summary>
    public sealed record PythonCitationDto(
        [property: JsonPropertyName("article")] string? Article,
        [property: JsonPropertyName("clause")] string? Clause,
        [property: JsonPropertyName("point")] string? Point,
        [property: JsonPropertyName("document_number")] string? DocumentNumber,
        [property: JsonPropertyName("doc_title")] string? DocTitle,
        [property: JsonPropertyName("text")] string? Text,
        [property: JsonPropertyName("effective_from")] string? EffectiveFrom,
        [property: JsonPropertyName("effective_to")] string? EffectiveTo
    );

    /// <summary>
    /// Proactive next-step action returned by the Python AI service (snake_case).
    /// </summary>
    public sealed record PythonSuggestedActionDto(
        [property: JsonPropertyName("type")] string Type,
        [property: JsonPropertyName("label")] string Label,
        [property: JsonPropertyName("metadata")] Dictionary<string, JsonElement>? Metadata = null
    );

    /// <summary>
    /// Response returned by the Python AI service (snake_case).
    /// </summary>
    public sealed record PythonQueryResponse(
        [property: JsonPropertyName("scope_result")] string ScopeResult,
        [property: JsonPropertyName("answer_status")] string AnswerStatus,
        [property: JsonPropertyName("period_start")] string? PeriodStart,
        [property: JsonPropertyName("period_end")] string? PeriodEnd,
        [property: JsonPropertyName("answer")] string Answer,
        [property: JsonPropertyName("citations")] IReadOnlyList<PythonCitationDto>? Citations,
        [property: JsonPropertyName("suggested_actions")]
            IReadOnlyList<PythonSuggestedActionDto>? SuggestedActions = null
    );
}
