using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Ingestion.Dtos;
using Caps.Ingestion.DTOs.Requests;
using Caps.Ingestion.DTOs.Responses;
using Caps.Ingestion.Features.Documents;
using Microsoft.AspNetCore.Mvc;
using static Caps.Ingestion.Dtos.AiServiceDtos;

namespace Caps.Ingestion.Controllers;

/// <summary>Legal document versions a Knowledge Admin reviews before they are indexed for the AI.</summary>
[ApiController, RequirePermission(Permission.KnowledgeManage)]
[Route("api/v1/knowledge/documents")]
public sealed class KnowledgeDocumentsController(ICurrentUser currentUser) : ControllerBase
{
    private const long UploadLimit = DocumentFiles.MaxBytes + (64 * 1024);

    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Lists document versions of any status, newest first.</summary>
    /// <remarks>
    /// status is repeatable (status=APPROVED&amp;status=INDEX_FAILED); leave it out for every status. Use it to
    /// reach INDEX_FAILED versions, which leave the pending queue once approved. page starts at 1; pageSize
    /// defaults to 20 and is at most 100.
    /// </remarks>
    /// <response code="200">The page with the total number of matching documents.</response>
    /// <response code="400">INVALID_PAGING or INVALID_DOCUMENT_STATUS.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    [HttpGet]
    public async Task<IActionResult> List(
        [FromServices]
            IQueryHandler<ListDocumentsQuery, PageResponse<DocumentSummaryResponse>> handler,
        CancellationToken ct,
        [FromQuery] string[]? status = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20
    )
    {
        var documents = await handler.HandleAsync(new(status ?? [], page, pageSize), ct);
        return Ok(ApiResponse<PageResponse<DocumentSummaryResponse>>.Ok(documents));
    }

    /// <summary>Lists documents waiting for review (PENDING), oldest first.</summary>
    /// <remarks>
    /// page starts at 1; pageSize defaults to 20 and is at most 100. hasContent = false means the worker has not
    /// split the uploaded file yet; lastError says why it could not.
    /// </remarks>
    /// <response code="200">The page with the total number of pending documents.</response>
    /// <response code="400">INVALID_PAGING.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    [HttpGet("pending")]
    public async Task<IActionResult> ListPending(
        [FromServices]
            IQueryHandler<ListPendingDocumentsQuery, PageResponse<DocumentSummaryResponse>> handler,
        CancellationToken ct,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20
    )
    {
        var documents = await handler.HandleAsync(new(page, pageSize), ct);
        return Ok(ApiResponse<PageResponse<DocumentSummaryResponse>>.Ok(documents));
    }

    /// <summary>Lists every document that has vectors in the AI collection, with its chunk count.</summary>
    /// <remarks>
    /// Read from Qdrant through ai-service, not from the version table. status is the matching version's status,
    /// or null when the vectors have no version row (loaded outside ingestion); those come first.
    /// </remarks>
    /// <response code="200">The documents in the collection.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    /// <response code="503">AI_SERVICE_UNAVAILABLE: ai-service or Qdrant did not answer.</response>
    [HttpGet("collection")]
    public async Task<IActionResult> ListCollection(
        [FromServices]
            IQueryHandler<
            ListCollectionDocumentsQuery,
            IReadOnlyList<CollectionDocumentResponse>
        > handler,
        CancellationToken ct
    )
    {
        var documents = await handler.HandleAsync(new(), ct);
        return Ok(ApiResponse<IReadOnlyList<CollectionDocumentResponse>>.Ok(documents));
    }

    /// <summary>Lists the chunks the AI holds for one document, in chunk order.</summary>
    /// <remarks>Read from Qdrant through ai-service; works for documents with or without a version row.</remarks>
    /// <response code="200">The stored chunks with their article, clause, point and text.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    /// <response code="404">DOCUMENT_NOT_FOUND: the collection has no vectors for this id.</response>
    /// <response code="503">AI_SERVICE_UNAVAILABLE.</response>
    [HttpGet("collection/{id:guid}/chunks")]
    public async Task<IActionResult> CollectionChunks(
        Guid id,
        [FromServices]
            IQueryHandler<
            GetCollectionDocumentChunksQuery,
            IReadOnlyList<AiDocumentChunkDto>
        > handler,
        CancellationToken ct
    )
    {
        var chunks = await handler.HandleAsync(new(id), ct);
        return Ok(ApiResponse<IReadOnlyList<AiDocumentChunkDto>>.Ok(chunks));
    }

    /// <summary>Deletes vectors that have no stored version from the AI collection.</summary>
    /// <remarks>
    /// Only for vectors without metadata; the reason (at most 1000 characters) and who deleted them go to the
    /// ingestion log. Vectors of a stored version must be deleted with that version instead.
    /// </remarks>
    /// <response code="200">The number of vectors removed.</response>
    /// <response code="400">The reason is missing, blank or longer than 1000 characters.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    /// <response code="404">DOCUMENT_NOT_FOUND: the collection has no vectors for this id.</response>
    /// <response code="409">COLLECTION_DOCUMENT_HAS_VERSION.</response>
    /// <response code="503">SESSION_CHECK_UNAVAILABLE or AI_SERVICE_UNAVAILABLE.</response>
    [HttpDelete("collection/{id:guid}"), RequireSessionCheck]
    public async Task<IActionResult> DeleteCollectionDocument(
        Guid id,
        DeleteDocumentRequest request,
        [FromServices] ICommandHandler<DeleteCollectionDocumentCommand, int> handler,
        CancellationToken ct
    )
    {
        var deleted = await handler.HandleAsync(new(id, UserId, request.Reason), ct);
        return Ok(ApiResponse<object>.Ok(new { deletedVectorsCount = deleted }));
    }

    /// <summary>Updates validity dates or lifecycle status of an orphan collection document in Qdrant.</summary>
    /// <remarks>
    /// Only for vectors without a stored Postgres version; documents with a stored version must use
    /// PATCH /api/v1/knowledge/documents/{id}/metadata instead. Allows partial updates of effectiveFrom,
    /// effectiveTo (or clearEffectiveTo = true), and lifecycle status (INDEXED, EXPIRED, REVOKED, ARCHIVED).
    /// Setting status requires reason (at most 1000 characters), which is recorded in the ingestion audit log
    /// alongside who updated it and the matched vector count.
    /// </remarks>
    /// <response code="200">The updated document status and synchronized vector count.</response>
    /// <response code="400">METADATA_UPDATE_EMPTY, INVALID_DOCUMENT_STATUS, STATUS_REASON_REQUIRED, or INVALID_EFFECTIVE_PERIOD.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    /// <response code="404">DOCUMENT_NOT_FOUND: the collection has no vectors for this id.</response>
    /// <response code="409">COLLECTION_DOCUMENT_HAS_VERSION.</response>
    /// <response code="503">SESSION_CHECK_UNAVAILABLE or AI_SERVICE_UNAVAILABLE.</response>
    [HttpPatch("collection/{id:guid}/metadata"), RequireSessionCheck]
    public async Task<IActionResult> UpdateCollectionDocumentMetadata(
        Guid id,
        UpdateDocumentMetadataRequest request,
        [FromServices]
            ICommandHandler<
            UpdateCollectionDocumentMetadataCommand,
            DocumentActionResponseDto
        > handler,
        CancellationToken ct
    )
    {
        var result = await handler.HandleAsync(new(id, UserId, request), ct);
        return Ok(ApiResponse<DocumentActionResponseDto>.Ok(result));
    }

    /// <summary>Returns one document version for the split-screen review.</summary>
    /// <remarks>
    /// contentJson is the parsed text shown next to the original: fileUrl streams an uploaded file, while crawled
    /// documents link to sourceUrl on the crawled site. metadata.ingest is the crawler's suggestion.
    /// </remarks>
    /// <response code="200">The document with its legal source and parsed content.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    /// <response code="404">DOCUMENT_NOT_FOUND.</response>
    [HttpGet("{id:guid}/preview")]
    public async Task<IActionResult> Preview(
        Guid id,
        [FromServices] IQueryHandler<GetDocumentPreviewQuery, DocumentPreviewResponse> handler,
        CancellationToken ct
    )
    {
        var document = await handler.HandleAsync(new(id), ct);
        return Ok(ApiResponse<DocumentPreviewResponse>.Ok(document));
    }

    /// <summary>Downloads the original file of an uploaded document.</summary>
    /// <remarks>Crawled documents have no stored file: open sourceUrl from the preview instead.</remarks>
    /// <response code="200">The file bytes.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    /// <response code="404">DOCUMENT_NOT_FOUND or DOCUMENT_FILE_NOT_STORED.</response>
    [HttpGet("{id:guid}/file")]
    public async Task<IActionResult> OpenFile(
        Guid id,
        [FromServices] IQueryHandler<OpenDocumentFileQuery, DocumentFile> handler,
        CancellationToken ct
    )
    {
        var file = await handler.HandleAsync(new(id), ct);
        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers.CacheControl = "private, no-store";
        return File(file.Content, file.ContentType, file.FileName);
    }

    /// <summary>Rejects a pending document with a reason.</summary>
    /// <remarks>
    /// Only PENDING documents can be rejected; the document then leaves the pending queue. The reason (at most
    /// 1000 characters) is kept as rejectionReason, and approvedBy/approvedAt record who decided and when.
    /// </remarks>
    /// <response code="200">Rejected.</response>
    /// <response code="400">The reason is missing, blank or longer than 1000 characters.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    /// <response code="404">DOCUMENT_NOT_FOUND.</response>
    /// <response code="409">DOCUMENT_NOT_PENDING: the document was already decided.</response>
    /// <response code="503">SESSION_CHECK_UNAVAILABLE: the session could not be checked.</response>
    [HttpPost("{id:guid}/reject"), RequireSessionCheck]
    public async Task<IActionResult> Reject(
        Guid id,
        RejectDocumentRequest r,
        [FromServices] ICommandHandler<RejectDocumentCommand> handler,
        CancellationToken ct
    )
    {
        await handler.HandleAsync(r.ToCommand(UserId, currentUser.Email, id), ct);
        return Ok(ApiResponse.Message("Document rejected."));
    }

    /// <summary>Ticks one parsed unit off the review checklist.</summary>
    /// <remarks>
    /// Sets reviewed = true on the unit in contentJson, so every admin sees the same checklist after a reload.
    /// Marking a unit twice is harmless. Only PENDING documents are reviewed; parsing the file again starts the
    /// checklist over.
    /// </remarks>
    /// <response code="200">Marked reviewed.</response>
    /// <response code="400">unitId is missing or longer than 128 characters.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    /// <response code="404">DOCUMENT_NOT_FOUND or UNIT_NOT_FOUND.</response>
    /// <response code="409">DOCUMENT_NOT_PENDING.</response>
    [HttpPost("{id:guid}/reviewed-units")]
    public async Task<IActionResult> MarkUnitReviewed(
        Guid id,
        MarkUnitReviewedRequest r,
        [FromServices] ICommandHandler<MarkUnitReviewedCommand> handler,
        CancellationToken ct
    )
    {
        await handler.HandleAsync(r.ToCommand(id), ct);
        return Ok(ApiResponse.Message("Unit marked reviewed."));
    }

    /// <summary>Ticks several parsed units off the review checklist in one call.</summary>
    /// <remarks>
    /// Used by "mark the whole article / document reviewed". All or nothing: when one unitId is not in
    /// contentJson nothing is marked. At most 2000 ids. Only PENDING documents are reviewed.
    /// </remarks>
    /// <response code="200">All units marked reviewed.</response>
    /// <response code="400">unitIds is empty or has more than 2000 items.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    /// <response code="404">DOCUMENT_NOT_FOUND or UNIT_NOT_FOUND.</response>
    /// <response code="409">DOCUMENT_NOT_PENDING.</response>
    [HttpPost("{id:guid}/reviewed-units/batch")]
    public async Task<IActionResult> MarkUnitsReviewed(
        Guid id,
        MarkUnitsReviewedRequest r,
        [FromServices] ICommandHandler<MarkUnitsReviewedCommand> handler,
        CancellationToken ct
    )
    {
        await handler.HandleAsync(r.ToCommand(id), ct);
        return Ok(ApiResponse.Message("Units marked reviewed."));
    }

    /// <summary>Sends a pending upload back to the crawler worker to be split again (REPROCESS_REQUIRED).</summary>
    /// <remarks>
    /// The parsed content and last error are cleared and the stored file is parsed again; the version stays
    /// PENDING and returns to review once hasContent is true. The reason (at most 1000 characters) is kept in
    /// metadata.reprocess with who asked and when. Crawled versions keep no original, so crawl them again.
    /// </remarks>
    /// <response code="200">Sent back to parsing.</response>
    /// <response code="400">The reason is missing, blank or longer than 1000 characters.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    /// <response code="404">DOCUMENT_NOT_FOUND.</response>
    /// <response code="409">DOCUMENT_NOT_PENDING or REPROCESS_UPLOAD_ONLY.</response>
    /// <response code="503">SESSION_CHECK_UNAVAILABLE: the session could not be checked.</response>
    [HttpPost("{id:guid}/reprocess"), RequireSessionCheck]
    public async Task<IActionResult> Reprocess(
        Guid id,
        ReprocessDocumentRequest r,
        [FromServices] ICommandHandler<ReprocessDocumentCommand> handler,
        CancellationToken ct
    )
    {
        await handler.HandleAsync(r.ToCommand(UserId, id), ct);
        return Ok(ApiResponse.Message("Document sent back to parsing."));
    }

    /// <summary>Stops the AI from using an indexed version.</summary>
    /// <remarks>
    /// INDEXED → ARCHIVED; its vectors are marked ARCHIVED in Qdrant, and RAG only retrieves APPROVED ones. The
    /// reason (at most 1000 characters) is kept in metadata.retire with who decided and when.
    /// </remarks>
    /// <response code="200">Retired.</response>
    /// <response code="400">The reason is missing, blank or longer than 1000 characters.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    /// <response code="404">DOCUMENT_NOT_FOUND.</response>
    /// <response code="409">DOCUMENT_NOT_INDEXED.</response>
    /// <response code="503">AI_SERVICE_UNAVAILABLE or SESSION_CHECK_UNAVAILABLE.</response>
    [HttpPost("{id:guid}/retire"), RequireSessionCheck]
    public async Task<IActionResult> Retire(
        Guid id,
        RetireDocumentRequest r,
        [FromServices] ICommandHandler<RetireDocumentCommand> handler,
        CancellationToken ct
    )
    {
        await handler.HandleAsync(r.ToCommand(UserId, id), ct);
        return Ok(ApiResponse.Message("Document retired."));
    }

    /// <summary>Uploads a legal document file for review (multipart form).</summary>
    /// <remarks>
    /// file: PDF or DOCX up to 20 MB, checked by its content. documentNumber, docType and title describe the
    /// legal source; a number already stored adds a new version and keeps the stored metadata. The document is
    /// PENDING without content until the crawler worker has split it into articles (hasContent). Nothing is stored
    /// unless the title has a term of an enabled crawl keyword group or the number is a seed.
    /// </remarks>
    /// <response code="200">The new document version.</response>
    /// <response code="400">Invalid fields, FILE_REQUIRED, FILE_TOO_LARGE, FILE_INVALID_TYPE, INVALID_EFFECTIVE_PERIOD or DOCUMENT_OUT_OF_SCOPE (the title has no enabled keyword and the number is not a seed).</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    /// <response code="409">DOCUMENT_DUPLICATE: the same file was already uploaded.</response>
    [HttpPost("upload")]
    [RequestSizeLimit(UploadLimit), RequestFormLimits(MultipartBodyLengthLimit = UploadLimit)]
    public async Task<IActionResult> Upload(
        [FromForm] UploadDocumentRequest r,
        [FromServices] ICommandHandler<UploadDocumentCommand, DocumentSummaryResponse> handler,
        CancellationToken ct
    )
    {
        // Size and format are checked from the bytes themselves
        await using var buffer = new MemoryStream();
        if (r.File != null)
            await r.File.CopyToAsync(buffer, ct);
        var document = await handler.HandleAsync(r.ToCommand(UserId, buffer.ToArray()), ct);
        return Ok(ApiResponse<DocumentSummaryResponse>.Ok(document));
    }
}
