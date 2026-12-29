using Caps.Common.Domain;

namespace Caps.Ingestion;

/// <summary>Business error codes of the ingestion service; the FE relies on these codes.</summary>
public static class IngestionErrors
{
    public static AppException InvalidPaging(int maxPageSize) =>
        new(
            ErrorType.Validation,
            "INVALID_PAGING",
            $"page must be at least 1 and pageSize between 1 and {maxPageSize}."
        );

    public static AppException InvalidSearchKeyword() =>
        new(
            ErrorType.Validation,
            "INVALID_SEARCH_KEYWORD",
            "Enter a keyword of 1 to 200 characters."
        );

    public static AppException VbplSearchUnavailable() =>
        new(ErrorType.Unavailable, "VBPL_SEARCH_UNAVAILABLE", "VBPL search is unavailable.");

    public static AppException InvalidVbplSelection() =>
        new(ErrorType.Validation, "INVALID_VBPL_SELECTION", "Select 1 to 50 valid VBPL documents.");

    public static AppException InvalidCrawlSource(string source) =>
        new(
            ErrorType.Validation,
            "INVALID_CRAWL_SOURCE",
            $"Unknown crawl source: {source}. Use vbpl or mof."
        );

    public static AppException InvalidKeywordSet(string reason) =>
        new(ErrorType.Validation, "INVALID_KEYWORD_SET", reason);

    public static AppException CrawlAlreadyRunning() =>
        new(ErrorType.Conflict, "CRAWL_ALREADY_RUNNING", "A crawl job is already running.");

    public static AppException CrawlJobNotFound() =>
        new(ErrorType.NotFound, "CRAWL_JOB_NOT_FOUND", "Crawl job not found.");

    public static AppException CrawlJobNotRunning() =>
        new(ErrorType.Conflict, "CRAWL_JOB_NOT_RUNNING", "The crawl job has already finished.");

    public static AppException InvalidCrawlJobStatus(string status) =>
        new(
            ErrorType.Validation,
            "INVALID_CRAWL_JOB_STATUS",
            $"A crawl job finishes as SUCCEEDED or FAILED, not {status}."
        );

    public static AppException InvalidDocumentSource(string source) =>
        new(ErrorType.Validation, "INVALID_DOCUMENT_SOURCE", $"Unknown document source: {source}.");

    public static AppException InvalidDocumentStatus(string status) =>
        new(ErrorType.Validation, "INVALID_DOCUMENT_STATUS", $"Unknown document status: {status}.");

    public static AppException InvalidContentJson() =>
        new(ErrorType.Validation, "INVALID_CONTENT_JSON", "content_json must be a JSON object.");

    public static AppException FileRequired() =>
        new(ErrorType.Validation, "FILE_REQUIRED", "File is required.");

    public static AppException FileTooLarge(int maxBytes) =>
        new(
            ErrorType.Validation,
            "FILE_TOO_LARGE",
            $"File must be {maxBytes / 1024 / 1024} MB or smaller."
        );

    public static AppException FileInvalidType() =>
        new(ErrorType.Validation, "FILE_INVALID_TYPE", "Only PDF or DOCX files are allowed.");

    public static AppException InvalidEffectivePeriod() =>
        new(
            ErrorType.Validation,
            "INVALID_EFFECTIVE_PERIOD",
            "effectiveFrom must not be after effectiveTo."
        );

    public static AppException DocumentNotFound() =>
        new(ErrorType.NotFound, "DOCUMENT_NOT_FOUND", "Document not found.");

    public static AppException CollectionDocumentHasVersion() =>
        new(
            ErrorType.Conflict,
            "COLLECTION_DOCUMENT_HAS_VERSION",
            "These vectors belong to a stored version; delete that version instead."
        );

    public static AppException UnitNotFound() =>
        new(ErrorType.NotFound, "UNIT_NOT_FOUND", "The document has no parsed unit with this id.");

    public static AppException DocumentFileNotStored() =>
        new(
            ErrorType.NotFound,
            "DOCUMENT_FILE_NOT_STORED",
            "Only uploaded documents keep their original file; open sourceUrl instead."
        );

    public static AppException DocumentNotPending() =>
        new(
            ErrorType.Conflict,
            "DOCUMENT_NOT_PENDING",
            "The document has already been decided and can no longer change."
        );

    public static AppException InvalidParseResult() =>
        new(ErrorType.Validation, "INVALID_PARSE_RESULT", "Send either contentJson or error.");

    public static AppException DocumentDuplicate() =>
        new(ErrorType.Conflict, "DOCUMENT_DUPLICATE", "This file has already been uploaded.");

    public static AppException DocumentOutOfScope() =>
        new(
            ErrorType.Validation,
            "DOCUMENT_OUT_OF_SCOPE",
            "The title has no term of an enabled keyword group and the number is not a seed; fix the title or extend the keyword set."
        );

    public static AppException SourceNotFound() =>
        new(ErrorType.NotFound, "SOURCE_NOT_FOUND", "Legal source not found.");

    public static AppException InternalKeyInvalid() =>
        new(ErrorType.Unauthorized, "INTERNAL_KEY_INVALID", "Missing or wrong internal key.");

    public static AppException DocumentParseFailed() =>
        new(
            ErrorType.Conflict,
            "DOCUMENT_PARSE_FAILED",
            "The document failed content parsing and cannot be indexed."
        );

    public static AppException DocumentNotParsed() =>
        new(
            ErrorType.Conflict,
            "DOCUMENT_NOT_PARSED",
            "The document has not been parsed yet and cannot be approved."
        );

    public static AppException DocumentNotIndexFailed() =>
        new(
            ErrorType.Conflict,
            "DOCUMENT_NOT_INDEX_FAILED",
            "Only INDEX_FAILED documents can be retried."
        );

    public static AppException IndexRetryExceeded(int maxRetry) =>
        new(
            ErrorType.Conflict,
            "INDEX_RETRY_EXCEEDED",
            $"Maximum index retry limit ({maxRetry}) reached."
        );

    public static AppException MetadataUpdateEmpty() =>
        new(
            ErrorType.Validation,
            "METADATA_UPDATE_EMPTY",
            "Provide at least one metadata field to update."
        );

    public static AppException StatusReasonRequired() =>
        new(
            ErrorType.Validation,
            "STATUS_REASON_REQUIRED",
            "A reason is required to change the document status."
        );

    public static AppException InvalidLifecycleStatus(string status) =>
        new(
            ErrorType.Validation,
            "INVALID_DOCUMENT_STATUS",
            $"Unsupported lifecycle status '{status}'. Use INDEXED, EXPIRED, REVOKED, or ARCHIVED."
        );

    public static AppException DocumentNotIndexed() =>
        new(
            ErrorType.Conflict,
            "DOCUMENT_NOT_INDEXED",
            "Document status lifecycle updates apply only to indexed documents."
        );

    public static AppException ReprocessUploadOnly() =>
        new(
            ErrorType.Conflict,
            "REPROCESS_UPLOAD_ONLY",
            "Only uploaded documents can be parsed again; crawled originals are not stored, crawl again instead."
        );

    public static AppException AiServiceUnavailable(string detail) =>
        new(ErrorType.Unavailable, "AI_SERVICE_UNAVAILABLE", detail);
}
