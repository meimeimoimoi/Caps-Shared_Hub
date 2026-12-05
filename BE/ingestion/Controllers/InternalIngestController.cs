using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Ingestion.DTOs.Requests;
using Caps.Ingestion.DTOs.Responses;
using Caps.Ingestion.Features.CrawlJobs;
using Caps.Ingestion.Features.Documents;
using Caps.Ingestion.Security;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Ingestion.Controllers;

/// <summary>
/// Endpoints for the Python crawler worker (crawler/worker.py). They need the X-Internal-Key header instead
/// of a user token, and the gateway does not route them.
/// </summary>
[ApiController, RequireInternalKey, Route("internal")]
public sealed class InternalIngestController : ControllerBase
{
    /// <summary>Starts this week's scheduled crawl; called by the cronjob service.</summary>
    /// <remarks>
    /// Safe to call repeatedly: once a scheduled run this week is RUNNING or SUCCEEDED, nothing starts. A FAILED
    /// run is retried, at most 3 scheduled runs a week. Weeks start on Monday, Vietnam time (UTC+7).
    /// </remarks>
    /// <response code="202">The new job, RUNNING (trigger_type SCHEDULED).</response>
    /// <response code="204">This week's scheduled crawl already ran or is running.</response>
    /// <response code="400">Invalid body or INVALID_CRAWL_SOURCE.</response>
    /// <response code="401">INTERNAL_KEY_INVALID.</response>
    /// <response code="409">CRAWL_ALREADY_RUNNING: a manual crawl is running; call again later.</response>
    [HttpPost("crawl-jobs/scheduled")]
    public async Task<IActionResult> TriggerScheduledCrawl(
        ScheduledCrawlRequest r,
        [FromServices] ICommandHandler<TriggerScheduledCrawlCommand, CrawlJobResponse?> handler,
        CancellationToken ct
    )
    {
        var job = await handler.HandleAsync(r.ToCommand(), ct);
        if (job is null)
            return NoContent();
        return Accepted(ApiResponse<CrawlJobResponse>.Ok(job));
    }

    /// <summary>Imports one document found by a crawl job.</summary>
    /// <remarks>
    /// Body: one crawler export file (schema_version 2) as written to export/; chunks are ignored. The document
    /// becomes a PENDING version of its legal source. legal_source.metadata.related_from of an amending or
    /// replacing relation adds a legal_amendment link to that source when it is already imported. A file hash
    /// already stored is skipped (imported = false, only a new link is saved), so resending is safe.
    /// </remarks>
    /// <response code="200">The document id and whether it was new.</response>
    /// <response code="400">Invalid body, INVALID_DOCUMENT_SOURCE or INVALID_CONTENT_JSON.</response>
    /// <response code="401">INTERNAL_KEY_INVALID.</response>
    /// <response code="404">CRAWL_JOB_NOT_FOUND.</response>
    /// <response code="409">CRAWL_JOB_NOT_RUNNING.</response>
    [HttpPost("crawl-jobs/{id:guid}/documents")]
    public async Task<IActionResult> ImportDocument(
        Guid id,
        CrawledDocumentRequest r,
        [FromServices]
            ICommandHandler<ImportCrawledDocumentCommand, ImportedDocumentResponse> handler,
        CancellationToken ct
    )
    {
        var document = await handler.HandleAsync(r.ToCommand(id), ct);
        return Ok(ApiResponse<ImportedDocumentResponse>.Ok(document));
    }

    /// <summary>Records the latest milestone of a running crawl job.</summary>
    /// <remarks>
    /// Replaces detail.progress ({ stage, done, total, message, updatedAt }); admins poll it through
    /// GET /api/v1/knowledge/crawl-jobs/{id}.
    /// </remarks>
    /// <response code="200">Progress saved.</response>
    /// <response code="400">Invalid body.</response>
    /// <response code="401">INTERNAL_KEY_INVALID.</response>
    /// <response code="404">CRAWL_JOB_NOT_FOUND.</response>
    /// <response code="409">CRAWL_JOB_NOT_RUNNING.</response>
    [HttpPost("crawl-jobs/{id:guid}/progress")]
    public async Task<IActionResult> ReportCrawlProgress(
        Guid id,
        ReportCrawlProgressRequest r,
        [FromServices] ICommandHandler<ReportCrawlProgressCommand> handler,
        CancellationToken ct
    )
    {
        await handler.HandleAsync(r.ToCommand(id), ct);
        return Ok(ApiResponse.Message("Progress saved."));
    }

    /// <summary>Records the end of a crawl job.</summary>
    /// <remarks>
    /// status: SUCCEEDED or FAILED. detail (the worker's summary or error) is kept under detail.result,
    /// next to the original request.
    /// </remarks>
    /// <response code="200">The finished job.</response>
    /// <response code="400">Invalid body or INVALID_CRAWL_JOB_STATUS.</response>
    /// <response code="401">INTERNAL_KEY_INVALID.</response>
    /// <response code="404">CRAWL_JOB_NOT_FOUND.</response>
    /// <response code="409">CRAWL_JOB_NOT_RUNNING.</response>
    [HttpPost("crawl-jobs/{id:guid}/complete")]
    public async Task<IActionResult> CompleteCrawlJob(
        Guid id,
        CompleteCrawlJobRequest r,
        [FromServices] ICommandHandler<CompleteCrawlJobCommand, CrawlJobResponse> handler,
        CancellationToken ct
    )
    {
        var job = await handler.HandleAsync(r.ToCommand(id), ct);
        return Ok(ApiResponse<CrawlJobResponse>.Ok(job));
    }

    /// <summary>Downloads an uploaded original so the worker can split it into articles.</summary>
    /// <response code="200">The file bytes.</response>
    /// <response code="401">INTERNAL_KEY_INVALID.</response>
    /// <response code="404">DOCUMENT_NOT_FOUND or DOCUMENT_FILE_NOT_STORED.</response>
    [HttpGet("documents/{id:guid}/file")]
    public async Task<IActionResult> OpenDocumentFile(
        Guid id,
        [FromServices] IQueryHandler<OpenDocumentFileQuery, DocumentFile> handler,
        CancellationToken ct
    )
    {
        var file = await handler.HandleAsync(new(id), ct);
        return File(file.Content, file.ContentType, file.FileName);
    }

    /// <summary>Saves what the worker made of an uploaded file.</summary>
    /// <remarks>
    /// Send contentJson (same shape as in a crawler export) or error. Content clears an earlier error; an
    /// error is shown to the reviewer as lastError. Only PENDING documents change.
    /// </remarks>
    /// <response code="200">Saved.</response>
    /// <response code="400">INVALID_PARSE_RESULT or INVALID_CONTENT_JSON.</response>
    /// <response code="401">INTERNAL_KEY_INVALID.</response>
    /// <response code="404">DOCUMENT_NOT_FOUND.</response>
    /// <response code="409">DOCUMENT_NOT_PENDING.</response>
    [HttpPost("documents/{id:guid}/content")]
    public async Task<IActionResult> SaveDocumentContent(
        Guid id,
        SaveParsedContentRequest r,
        [FromServices] ICommandHandler<SaveParsedContentCommand> handler,
        CancellationToken ct
    )
    {
        await handler.HandleAsync(r.ToCommand(id), ct);
        return Ok(ApiResponse.Message("Content saved."));
    }
}
