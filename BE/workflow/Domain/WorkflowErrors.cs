using Caps.Common.Domain;

namespace Caps.Workflow.Domain;

/// <summary>Business error codes of the workflow service; the FE relies on these codes.</summary>
public static class WorkflowErrors
{
    public static AppException TemplateChanged() =>
        new(
            ErrorType.Conflict,
            "TEMPLATE_CHANGED",
            "Reload the latest template version before continuing."
        );

    public static AppException TemplateSelfApproval() =>
        new(
            ErrorType.Forbidden,
            "TEMPLATE_SELF_APPROVAL",
            "A maker cannot decide their own submission."
        );

    public static AppException FilingInvalid() =>
        new(
            ErrorType.Validation,
            "FILING_INVALID",
            "Say whether this is the first filing or which supplement it is, only when the form asks."
        );

    public static AppException DossierInvalid(string reason) =>
        new(
            ErrorType.Validation,
            "DOSSIER_INVALID",
            $"Supporting documents are invalid: {reason}."
        );

    public static AppException DocumentTypeNotTaken() =>
        new(
            ErrorType.Conflict,
            "DOCUMENT_TYPE_NOT_TAKEN",
            "This expert does not take this document type now."
        );

    public static AppException ChecklistChanged() =>
        new(ErrorType.Conflict, "CHECKLIST_CHANGED", "The checklist has a newer version.");

    /// <summary>The caller cannot use the current dispute assignment or original-file grant.</summary>
    public static AppException DisputeFileAccessDenied() =>
        new(
            ErrorType.Forbidden,
            "DISPUTE_FILE_ACCESS_DENIED",
            "Dispute file access is unavailable."
        );

    /// <summary>The selected preview facts or original-file request are invalid.</summary>
    public static AppException InvalidDisputeEvidence() =>
        new(
            ErrorType.Validation,
            "DISPUTE_EVIDENCE_INVALID",
            "Invalid dispute evidence selection."
        );

    public static AppException ReviewCaseNotFound() =>
        new(ErrorType.NotFound, "REVIEW_CASE_NOT_FOUND", "Review case not found.");

    public static AppException CaseStatusInvalid(string status) =>
        new(
            ErrorType.Conflict,
            "CASE_STATUS_INVALID",
            $"This action is not allowed while the case is {status}."
        );

    public static AppException RevisedContentInvalid() =>
        new(
            ErrorType.Validation,
            "REVISED_CONTENT_INVALID",
            "The edited draft must be a JSON object."
        );

    public static AppException DeadlinePassed() =>
        new(ErrorType.Conflict, "CASE_DEADLINE_PASSED", "The deadline for this step has passed.");

    public static AppException OfferInvalid() =>
        new(
            ErrorType.RuleViolation,
            "CASE_OFFER_INVALID",
            "The expert's price or turnaround for this service is not valid."
        );

    public static AppException TextRequired(string field, int max) =>
        new(
            ErrorType.Validation,
            "TEXT_REQUIRED",
            $"{field} is required and must be at most {max} characters."
        );

    public static AppException TextTooLong(string field, int max) =>
        new(ErrorType.Validation, "TEXT_TOO_LONG", $"{field} must be at most {max} characters.");

    public static AppException CaseAlreadyOpen() =>
        new(
            ErrorType.Conflict,
            "REVIEW_CASE_ALREADY_OPEN",
            "This document already has an open review."
        );

    public static AppException ResultInvalid() =>
        new(
            ErrorType.Validation,
            "REVIEW_RESULT_INVALID",
            "Result must be VERIFIED or CANNOT_VERIFY."
        );

    public static AppException InfoRequestClosed() =>
        new(
            ErrorType.Conflict,
            "INFO_REQUEST_CLOSED",
            "This information request is already answered or expired."
        );

    public static AppException InfoRequestLimit(int max) =>
        new(
            ErrorType.Conflict,
            "INFO_REQUEST_LIMIT",
            $"The expert may ask for more information at most {max} times per case."
        );

    public static AppException ExpertFieldMissing() =>
        new(
            ErrorType.Conflict,
            "EXPERT_FIELD_MISSING",
            "This expert does not cover the fields this document type needs."
        );

    public static AppException DocumentTypeNotOpen() =>
        new(
            ErrorType.Conflict,
            "DOCUMENT_TYPE_NOT_OPEN",
            "This document type is not open for review yet."
        );

    public static AppException TaxYearNotOpen(IEnumerable<int> open) =>
        new(
            ErrorType.Conflict,
            "TAX_YEAR_NOT_OPEN",
            $"This document type only takes tax years {string.Join(", ", open)}."
        );

    public static AppException AttestationRequired() =>
        new(
            ErrorType.Validation,
            "ATTESTATION_REQUIRED",
            "Confirm the information, AI output and legal basis were checked before delivering."
        );

    public static AppException CitationsInvalid() =>
        new(
            ErrorType.Validation,
            "CITATIONS_INVALID",
            "A verified result needs at least one legal citation; at most 20, each up to 500 characters."
        );

    public static AppException ReturnWindowClosed() =>
        new(
            ErrorType.Conflict,
            "RETURN_WINDOW_CLOSED",
            "A case can be handed back without fault only within 2 hours of accepting it; withdraw instead."
        );

    public static AppException ReturnReasonInvalid() =>
        new(
            ErrorType.Validation,
            "RETURN_REASON_INVALID",
            "Pick one of the listed reasons to hand the case back."
        );

    public static AppException ContractNotAgreed() =>
        new(
            ErrorType.Validation,
            "CONTRACT_NOT_AGREED",
            "Agree to the current service contract to book; reload the page if it was just updated."
        );

    public static AppException PriceChanged(long? seen, long current) =>
        new(
            ErrorType.Conflict,
            "PRICE_CHANGED",
            $"The expert changed the price from {seen} to {current}."
        );

    public static AppException DisputeReasonInvalid() =>
        new(
            ErrorType.Validation,
            "DISPUTE_REASON_INVALID",
            "Choose one of the listed dispute reasons."
        );

    public static AppException FixFirst() =>
        new(
            ErrorType.Conflict,
            "FIX_FIRST",
            "Ask the expert to fix the result once before disputing it."
        );

    public static AppException FixNotAvailable() =>
        new(
            ErrorType.Conflict,
            "FIX_NOT_AVAILABLE",
            "The one fix request was used, or this case's contract does not include it."
        );

    public static AppException FixItemsInvalid(int max) =>
        new(ErrorType.Validation, "FIX_ITEMS_INVALID", $"List 1 to {max} errors to fix.");

    public static AppException FixRepliesInvalid() =>
        new(
            ErrorType.Validation,
            "FIX_REPLIES_INVALID",
            "Answer every error the client listed: fixed, or kept with the reason."
        );

    public static AppException FixUnchanged() =>
        new(
            ErrorType.Validation,
            "FIX_UNCHANGED",
            "Nothing changed since the first delivery. Correct the result, or keep it and say why."
        );

    public static AppException DisputeStatementExists() =>
        new(
            ErrorType.Conflict,
            "DISPUTE_STATEMENT_EXISTS",
            "The expert has already explained this dispute."
        );

    public static AppException DisputeStatementClosed() =>
        new(
            ErrorType.Conflict,
            "DISPUTE_STATEMENT_CLOSED",
            "The time to explain this dispute has ended."
        );

    public static AppException DisputeEvidenceClosed() =>
        new(
            ErrorType.Conflict,
            "DISPUTE_EVIDENCE_CLOSED",
            "The time to add evidence to this dispute has ended."
        );

    public static AppException DisputeAwaitingStatement(DateTimeOffset dueBy) =>
        new(
            ErrorType.Conflict,
            "DISPUTE_AWAITING_STATEMENT",
            $"The expert can still explain until {dueBy:O}; decide after that or once they have."
        );

    public static AppException DisputeAlreadyExtended() =>
        new(
            ErrorType.Conflict,
            "DISPUTE_ALREADY_EXTENDED",
            "The decision window was already extended once."
        );

    public static AppException DisputeExtensionReasonRequired(int minLength) =>
        new(
            ErrorType.Validation,
            "DISPUTE_EXTENSION_REASON_REQUIRED",
            $"Give a reason of at least {minLength} characters for extending the decision."
        );

    public static AppException DisputeRefundInvalid() =>
        new(
            ErrorType.Validation,
            "DISPUTE_REFUND_INVALID",
            "The refund must be 0 (rejected) or 50 percent (upheld)."
        );

    public static AppException DisputeNotFound() =>
        new(ErrorType.NotFound, "DISPUTE_NOT_FOUND", "This case has no dispute.");

    public static AppException DocumentNotFound() =>
        new(ErrorType.NotFound, "DOCUMENT_NOT_FOUND", "Document version not found.");

    public static AppException DraftEmpty() =>
        new(ErrorType.Validation, "DRAFT_EMPTY", "The draft has no filled fields to review.");

    public static AppException FeeAlreadySettled() =>
        new(
            ErrorType.Conflict,
            "CASE_FEE_SETTLED",
            "The fee of this case was already settled; repeat the last action to close the case."
        );

    public static AppException ExpertServiceUnavailable() =>
        new(
            ErrorType.NotFound,
            "EXPERT_SERVICE_UNAVAILABLE",
            "This expert does not offer this service right now."
        );

    /// <summary>The expert has no free slot; the same code the expert service gives when accepting.</summary>
    public static AppException ExpertFull() =>
        new(ErrorType.Conflict, "EXPERT_FULL", "This expert has no free slot right now.");

    public static AppException ServiceLinkUnavailable(string service) =>
        new(
            ErrorType.Unavailable,
            "SERVICE_LINK_UNAVAILABLE",
            $"The {service} service cannot be reached yet; try again later."
        );

    public static AppException SelfReview() =>
        new(ErrorType.RuleViolation, "CASE_SELF_REVIEW", "You cannot book your own service.");

    public static AppException ChatClosed(string status) =>
        new(
            ErrorType.Conflict,
            "CHAT_CLOSED",
            $"Messages cannot be sent while the case is {status}."
        );

    public static AppException MessageEmpty() =>
        new(ErrorType.Validation, "MESSAGE_EMPTY", "Message must not be empty.");

    public static AppException MessageTooLong(int max) =>
        new(ErrorType.Validation, "MESSAGE_TOO_LONG", $"Message must be at most {max} characters.");

    public static AppException MessageNotFound() =>
        new(ErrorType.NotFound, "MESSAGE_NOT_FOUND", "Message not found in this case.");

    public static AppException AttachmentRequired() =>
        new(ErrorType.Validation, "ATTACHMENT_REQUIRED", "Choose a file to upload.");

    public static AppException AttachmentTooLarge(int maxBytes) =>
        new(
            ErrorType.Validation,
            "ATTACHMENT_TOO_LARGE",
            $"A file may be at most {maxBytes / 1024 / 1024} MB."
        );

    public static AppException AttachmentTypeInvalid() =>
        new(
            ErrorType.Validation,
            "ATTACHMENT_TYPE_INVALID",
            "Upload a PDF, JPEG, PNG, WebP or Word (.docx) file."
        );

    public static AppException AttachmentsClosed(string status) =>
        new(
            ErrorType.Conflict,
            "ATTACHMENTS_CLOSED",
            $"Files cannot be added while the case is {status}."
        );

    public static AppException AttachmentLimit(int max) =>
        new(
            ErrorType.Conflict,
            "ATTACHMENT_LIMIT",
            $"Each party adds at most {max} files to a case."
        );

    public static AppException AttachmentDuplicate(string fileName) =>
        new(
            ErrorType.Conflict,
            "ATTACHMENT_DUPLICATE",
            $"The case already has the file {fileName}."
        );

    public static AppException AttachmentNotFound() =>
        new(ErrorType.NotFound, "ATTACHMENT_NOT_FOUND", "File not found.");

    public static AppException AttachmentNotRemovable() =>
        new(
            ErrorType.Conflict,
            "ATTACHMENT_NOT_REMOVABLE",
            "Only your own file that is not sent yet can be removed; once the answer is sent the file stays."
        );

    public static AppException RatingClosed(string status) =>
        new(
            ErrorType.Conflict,
            "RATING_CLOSED",
            $"A case can be rated only once it is over; it is {status}."
        );

    public static AppException RatingExists() =>
        new(ErrorType.Conflict, "RATING_EXISTS", "This case was already rated.");

    public static AppException RatingInvalid(int max) =>
        new(ErrorType.Validation, "RATING_INVALID", $"The rating must be from 1 to {max} stars.");

    public static AppException TemplateNotFound() =>
        new(ErrorType.NotFound, "TEMPLATE_NOT_FOUND", "Template not found.");

    public static AppException TemplateInvalid(string field) =>
        new(ErrorType.Validation, "TEMPLATE_INVALID", $"{field} is required.");

    public static AppException TemplateFileInvalid() =>
        new(
            ErrorType.Validation,
            "TEMPLATE_FILE_INVALID",
            "The template file must be a Word (.docx) document."
        );

    public static AppException TemplateFileNotFound() =>
        new(
            ErrorType.NotFound,
            "TEMPLATE_FILE_NOT_FOUND",
            "This template version has no sample file."
        );

    public static AppException TemplateNoDraft() =>
        new(
            ErrorType.Conflict,
            "TEMPLATE_NO_DRAFT",
            "The template has no draft version to publish."
        );

    public static AppException TemplateTaxYearInvalid() =>
        new(
            ErrorType.Validation,
            "TEMPLATE_TAX_YEAR_INVALID",
            "The template version needs the tax year its form applies to (2000-2100)."
        );

    public static AppException ChecklistNotFound() =>
        new(ErrorType.NotFound, "CHECKLIST_NOT_FOUND", "Checklist not found.");

    /// <summary>The checklist's type, tax year or rows break a rule.</summary>
    public static AppException ChecklistInvalid(string reason) =>
        new(ErrorType.Validation, "CHECKLIST_INVALID", $"Checklist is invalid: {reason}.");

    public static AppException ChecklistNoDraft() =>
        new(ErrorType.Conflict, "CHECKLIST_NO_DRAFT", "This checklist version is not a draft.");

    public static AppException FieldSchemaInvalid() =>
        new(
            ErrorType.Validation,
            "FIELD_SCHEMA_INVALID",
            "Field schema must be a non-empty JSON array of field objects."
        );

    /// <summary>The field schema breaks a rule of its fields (fillMode, semanticRole, formula, options, min/max).</summary>
    public static AppException FieldSchemaInvalid(string reason) =>
        new(ErrorType.Validation, "FIELD_SCHEMA_INVALID", $"Field schema is invalid: {reason}.");

    /// <summary>The template version's legal metadata breaks a rule (unknown key, bad list, trigger not a valid comparison).</summary>
    public static AppException LegalMetadataInvalid(string reason) =>
        new(
            ErrorType.Validation,
            "LEGAL_METADATA_INVALID",
            $"Legal metadata is invalid: {reason}."
        );

    /// <summary>A form value is outside its field's options or min/max.</summary>
    public static AppException InputInvalid(string reason) =>
        new(ErrorType.Validation, "INPUT_INVALID", $"Input is invalid: {reason}.");

    public static AppException ExtensionAlreadyRequested() =>
        new(
            ErrorType.Conflict,
            "EXTENSION_ALREADY_REQUESTED",
            "An extension can be asked once per case."
        );

    public static AppException ExtensionNotPending() =>
        new(
            ErrorType.Conflict,
            "EXTENSION_NOT_PENDING",
            "There is no extension waiting for an answer."
        );

    public static AppException ExtensionDaysInvalid(int max) =>
        new(
            ErrorType.Validation,
            "EXTENSION_DAYS_INVALID",
            $"An extension is 1 to {max} working days."
        );

    public static AppException ReportReasonInvalid(int min, int max) =>
        new(
            ErrorType.Validation,
            "REPORT_REASON_INVALID",
            $"Describe what happened in {min} to {max} characters."
        );

    public static AppException ExpertAlreadyReported() =>
        new(ErrorType.Conflict, "EXPERT_ALREADY_REPORTED", "This case was already reported.");

    public static AppException ExpertReportNotFound() =>
        new(ErrorType.NotFound, "EXPERT_REPORT_NOT_FOUND", "This case has no report.");

    /// <summary>The one admin who settles disputes may not book or take a case, or nobody could decide it.</summary>
    public static AppException DisputeAdminCannotTakePart() =>
        new(
            ErrorType.Forbidden,
            "DISPUTE_ADMIN_CANNOT_TAKE_PART",
            "An account that settles disputes cannot book or accept a review case."
        );

    public static AppException AdminIsParty() =>
        new(
            ErrorType.Forbidden,
            "ADMIN_IS_PARTY",
            "You are a party of this case; another admin must handle it."
        );

    public static AppException ClaimNotFound() =>
        new(ErrorType.NotFound, "CLAIM_NOT_FOUND", "This case has no compensation claim.");

    public static AppException ClaimLimitReached(int max) =>
        new(
            ErrorType.Conflict,
            "CLAIM_LIMIT_REACHED",
            $"This case already had {max} refused compensation claims."
        );

    public static AppException ClaimExists() =>
        new(ErrorType.Conflict, "CLAIM_EXISTS", "This case already has a compensation claim.");

    public static AppException ClaimWindowClosed(int years) =>
        new(
            ErrorType.Conflict,
            "CLAIM_WINDOW_CLOSED",
            $"A compensation claim is sent within {years} years of the case's end."
        );

    public static AppException ClaimAmountInvalid(long max) =>
        new(
            ErrorType.Validation,
            "CLAIM_AMOUNT_INVALID",
            $"Amounts are 0 to {max} VND, with at least one above zero."
        );

    public static AppException ClaimStatusInvalid(string status) =>
        new(
            ErrorType.Conflict,
            "CLAIM_STATUS_INVALID",
            $"This action is not allowed while the claim is {status}."
        );

    public static AppException ExpertReportClosed() =>
        new(ErrorType.Conflict, "EXPERT_REPORT_CLOSED", "This report was already closed.");
}
