using System.ComponentModel.DataAnnotations;
using Caps.Common.Application;

namespace Caps.Workflow.Api.DTOs.Requests;

public static class AiChatRequests
{
    public sealed record CreateConversationRequest([MaxLength(200)] string? Title);

    public sealed record ChatAttachmentRequest(
        [Required, MaxLength(255)] string FileName,
        [MaxLength(128)] string? ContentType,
        [Required, MaxLength(ChatAttachmentLimits.MaxEncodedChars)] string ContentBase64
    );

    public sealed record SendChatMessageRequest(
        [Required, MaxLength(4000)] string Content,
        DateOnly? PeriodStart,
        DateOnly? PeriodEnd,
        [MaxLength(ChatAttachmentLimits.MaxFiles)]
            IReadOnlyList<ChatAttachmentRequest>? Attachments = null
    ) : IValidatableObject
    {
        public IEnumerable<ValidationResult> Validate(ValidationContext validationContext) =>
            ChatAttachmentLimits.Validate(Attachments?.Select(file => file?.ContentBase64));
    }

    public sealed record ChatContextRequest(
        [Required, MaxLength(4000)] string Content,
        DateOnly? PeriodStart,
        DateOnly? PeriodEnd,
        [MaxLength(ChatAttachmentLimits.MaxFiles)]
            IReadOnlyList<ChatAttachmentRequest>? Attachments = null,
        [MaxLength(ChatAttachmentLimits.MaxFiles)] Guid[]? FileIds = null,
        Guid? ClarifyTargetId = null
    ) : IValidatableObject
    {
        public IEnumerable<ValidationResult> Validate(ValidationContext validationContext) =>
            ChatAttachmentLimits.Validate(Attachments?.Select(file => file?.ContentBase64));
    }

    public sealed record ClarifyChatMessageRequest(
        [Required, MaxLength(2000)] string ClarificationText,
        DateOnly? PeriodStart,
        DateOnly? PeriodEnd,
        [MaxLength(ChatAttachmentLimits.MaxFiles)]
            IReadOnlyList<ChatAttachmentRequest>? Attachments = null
    ) : IValidatableObject
    {
        public IEnumerable<ValidationResult> Validate(ValidationContext validationContext) =>
            ChatAttachmentLimits.Validate(Attachments?.Select(file => file?.ContentBase64));
    }

    public sealed record TransferDraftRequest(Guid? MessageId);

    public sealed record UpsertUserTaxProfileRequest(
        DateOnly? DefaultPeriodStart,
        DateOnly? DefaultPeriodEnd,
        [MaxLength(32)] string? RevenueTier,
        [MaxLength(200)] string? BusinessSector
    );

    public sealed record ReportChatAnswerRequest(
        [Required, MaxLength(32)] string Reason,
        [MaxLength(1000)] string? ReasonNote,
        int? CitationIndex,
        [MaxLength(2000)] string? QuotedText,
        [MaxLength(500)] string? SuggestedSource
    );
}
