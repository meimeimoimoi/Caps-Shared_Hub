using Caps.Common.Domain;

namespace Caps.Workflow.Domain.Exceptions;

/// <summary>Domain error factories for the workflow service.</summary>
public static class WorkflowErrors
{
    public static AppException TemplatePackageUnsafe() =>
        new(
            ErrorType.Validation,
            "WORKFLOW_TEMPLATE_UNSAFE",
            "The Word template does not meet the supported safety policy."
        );

    public static AppException TemplateFormatInvalid() =>
        new(
            ErrorType.Validation,
            "WORKFLOW_TEMPLATE_FORMAT_INVALID",
            "The file is not a valid Word document."
        );

    public static AppException TemplateTooLarge() =>
        new(
            ErrorType.Validation,
            "WORKFLOW_TEMPLATE_TOO_LARGE",
            "The Word template exceeds the size limit."
        );

    public static AppException TemplateEmbeddedFont() =>
        new(
            ErrorType.Validation,
            "WORKFLOW_TEMPLATE_EMBEDDED_FONT",
            "The Word template contains an unsupported embedded font."
        );

    public static AppException TemplateLegacyDrawing() =>
        new(
            ErrorType.Validation,
            "WORKFLOW_TEMPLATE_LEGACY_DRAWING",
            "The Word template contains an unsupported legacy drawing."
        );

    public static AppException DocumentExportUnavailable() =>
        new(
            ErrorType.Unavailable,
            "WORKFLOW_EXPORT_UNAVAILABLE",
            "Document export is temporarily unavailable. Please try again later."
        );

    // conversation
    public static AppException ConversationNotFound(Guid id) =>
        new(
            ErrorType.NotFound,
            "WORKFLOW_CONVERSATION_NOT_FOUND",
            $"Conversation with Id '{id}' was not found."
        );

    public static AppException ConversationAccessDenied() =>
        new(
            ErrorType.Forbidden,
            "WORKFLOW_CONVERSATION_ACCESS_DENIED",
            "Access denied to conversation"
        );

    public static AppException MessageNotFound(Guid id) =>
        new(
            ErrorType.NotFound,
            "WORKFLOW_MESSAGE_NOT_FOUND",
            $"Message with Id '{id}' was not found."
        );

    public static AppException QuotaExhausted() =>
        new(
            ErrorType.Validation,
            "WORKFLOW_AI_QUOTA_EXHAUSTED",
            "Your AI query quota has been exhausted. Please recharge your quota or account credit."
        );

    public static AppException InvalidClarificationTarget() =>
        new(
            ErrorType.Validation,
            "WORKFLOW_INVALID_CLARIFICATION_TARGET",
            "Only AI messages with status 'NEED_CLARIFICATION' can be clarified."
        );

    public static AppException ClarificationExpired() =>
        new(
            ErrorType.RuleViolation,
            "WORKFLOW_CLARIFICATION_EXPIRED",
            "The 24-hour clarification window has expired and this question has been closed due to insufficient information."
        );

    public static AppException RagQueryFailed() =>
        new(
            ErrorType.Unavailable,
            "WORKFLOW_RAG_SERVICE_UNAVAILABLE",
            "AI assistant is temporarily unavailable. Please try again later."
        );

    public static AppException InvalidChatAttachment(string detail) =>
        new(ErrorType.Validation, "WORKFLOW_INVALID_CHAT_ATTACHMENT", detail);

    public static AppException NoAnswerableMessageForDraftTransfer() =>
        new(
            ErrorType.Validation,
            "WORKFLOW_NO_ANSWERABLE_MESSAGE_FOR_DRAFT",
            "No answered AI message is available in this conversation to transfer into a draft."
        );

    // user tax profile
    public static AppException TaxProfileInvalidUserId() =>
        new(
            ErrorType.Validation,
            "WORKFLOW_TAX_PROFILE_INVALID_USER_ID",
            "User id cannot be empty."
        );

    public static AppException TaxProfileInvalidPeriod() =>
        new(
            ErrorType.Validation,
            "WORKFLOW_TAX_PROFILE_INVALID_PERIOD",
            "Default period start and end must both be provided (or both empty), and end date must be greater than or equal to start date."
        );

    public static AppException TaxProfileInvalidRevenueTier() =>
        new(
            ErrorType.Validation,
            "WORKFLOW_TAX_PROFILE_INVALID_REVENUE_TIER",
            "Revenue tier must be one of: UNDER_3B, FROM_3B_TO_50B, OVER_50B."
        );

    public static AppException TaxProfileBusinessSectorTooLong(int maxLength) =>
        new(
            ErrorType.Validation,
            "WORKFLOW_TAX_PROFILE_SECTOR_TOO_LONG",
            $"Business sector cannot exceed {maxLength} characters."
        );

    // document & draft
    public static AppException DocumentNotFound(Guid id) =>
        new(
            ErrorType.NotFound,
            "WORKFLOW_DOCUMENT_NOT_FOUND",
            $"Document with Id '{id}' was not found."
        );

    public static AppException DocumentAccessDenied() =>
        new(
            ErrorType.Forbidden,
            "WORKFLOW_DOCUMENT_ACCESS_DENIED",
            "You do not have permission to access or modify this document."
        );

    public static AppException DocumentInvalidPeriod() =>
        new(
            ErrorType.Validation,
            "WORKFLOW_DOCUMENT_INVALID_PERIOD",
            "A booked period must be one calendar year, 01/01 to 31/12; a document period may last at most 15 months."
        );

    public static AppException DocumentInUse() =>
        new(
            ErrorType.Conflict,
            "WORKFLOW_DOCUMENT_IN_USE",
            "This document has a review case or is under review, so it cannot be deleted."
        );

    public static AppException DocumentErasureRequired() =>
        new(
            ErrorType.Conflict,
            "WORKFLOW_DOCUMENT_ERASURE_REQUIRED",
            "Submit an erasure request for this document."
        );

    public static AppException InputRevisionChanged() =>
        new(
            ErrorType.Conflict,
            "WORKFLOW_INPUT_REVISION_CHANGED",
            "The saved input has changed. Reload before saving."
        );

    public static AppException DocumentInvalidJson(string field) =>
        new(
            ErrorType.Validation,
            "WORKFLOW_DOCUMENT_INVALID_JSON",
            $"'{field}' must be valid JSON."
        );

    public static AppException SnapshotConflict() =>
        new(
            ErrorType.Conflict,
            "WORKFLOW_SNAPSHOT_CONFLICT",
            "Another snapshot of this document was saved at the same time; try again."
        );

    public static AppException SnapshotNotFound(Guid id) =>
        new(
            ErrorType.NotFound,
            "WORKFLOW_SNAPSHOT_NOT_FOUND",
            $"Input snapshot with Id '{id}' was not found for this document."
        );

    public static AppException SnapshotRequired() =>
        new(
            ErrorType.Validation,
            "WORKFLOW_SNAPSHOT_REQUIRED",
            "No snapshot found. Please create an input snapshot before generating an AI draft."
        );

    public static AppException ReviewResultNotAccepted() =>
        new(
            ErrorType.Conflict,
            "REVIEW_RESULT_NOT_ACCEPTED",
            "Accept the expert's result before downloading the revised version."
        );

    public static AppException DocumentVersionNotFound(Guid id) =>
        new(
            ErrorType.NotFound,
            "WORKFLOW_DOCUMENT_VERSION_NOT_FOUND",
            $"Document version with Id '{id}' was not found."
        );

    public static AppException DraftGenerationFailed() =>
        new(
            ErrorType.Unavailable,
            "WORKFLOW_DRAFT_GENERATION_UNAVAILABLE",
            "Draft generation is temporarily unavailable. Please try again later."
        );

    public static AppException DraftInProgress() =>
        new(
            ErrorType.Conflict,
            "WORKFLOW_DRAFT_IN_PROGRESS",
            "A draft is already being generated for this document. Please wait."
        );

    public static AppException DraftCooldownActive() =>
        new(
            ErrorType.RuleViolation,
            "WORKFLOW_DRAFT_COOLDOWN",
            "A draft was recently generated for this document. Please wait before generating another."
        );

    // template
    public static AppException TemplateNotFound() =>
        new(
            ErrorType.NotFound,
            "WORKFLOW_TEMPLATE_NOT_FOUND",
            "Template not found or not published."
        );

    // chat answer reports
    public static AppException ChatReportNotAiAnswer() =>
        new(
            ErrorType.Validation,
            "WORKFLOW_CHAT_REPORT_NOT_AI_ANSWER",
            "Only AI answers can be reported."
        );

    public static AppException ChatReportReasonInvalid() =>
        new(ErrorType.Validation, "WORKFLOW_CHAT_REPORT_REASON_INVALID", "Choose a report reason.");

    public static AppException ChatReportNoteRequired() =>
        new(
            ErrorType.Validation,
            "WORKFLOW_CHAT_REPORT_NOTE_REQUIRED",
            "Describe the problem when the reason is OTHER."
        );

    public static AppException ChatReportCitationInvalid() =>
        new(
            ErrorType.Validation,
            "WORKFLOW_CHAT_REPORT_CITATION_INVALID",
            "The answer has no citation at this position."
        );

    public static AppException ChatReportTextTooLong(int max) =>
        new(
            ErrorType.Validation,
            "WORKFLOW_CHAT_REPORT_TEXT_TOO_LONG",
            $"A report field can be at most {max} characters."
        );

    public static AppException ChatReportStatusInvalid() =>
        new(
            ErrorType.Validation,
            "WORKFLOW_CHAT_REPORT_STATUS_INVALID",
            "Resolve a report as CONFIRMED or NOT_AN_ERROR."
        );

    public static AppException ChatAnswerAlreadyReported() =>
        new(
            ErrorType.Conflict,
            "WORKFLOW_CHAT_ANSWER_ALREADY_REPORTED",
            "You already reported this answer."
        );

    public static AppException ChatReportNotFound() =>
        new(ErrorType.NotFound, "WORKFLOW_CHAT_REPORT_NOT_FOUND", "The report was not found.");

    public static AppException ChatReportAlreadyResolved() =>
        new(
            ErrorType.Conflict,
            "WORKFLOW_CHAT_REPORT_ALREADY_RESOLVED",
            "This report was already resolved."
        );
}
