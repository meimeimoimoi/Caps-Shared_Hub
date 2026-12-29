using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Ingestion.DTOs.Requests;
using Caps.Ingestion.DTOs.Responses;
using Caps.Ingestion.Features.CrawlJobs;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Ingestion.Controllers;

/// <summary>Crawls of vbpl.vn and vbpq.mof.gov.vn that bring new legal documents into the review queue.</summary>
[ApiController, RequirePermission(Permission.KnowledgeManage)]
[Route("api/v1/knowledge/crawl-jobs")]
public sealed class KnowledgeCrawlJobsController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Lists crawl runs, newest first.</summary>
    /// <remarks>
    /// page starts at 1; pageSize defaults to 20 and is at most 100. Once a job has finished, detail.result
    /// holds the worker's summary or error.
    /// </remarks>
    /// <response code="200">The page with the total number of runs.</response>
    /// <response code="400">INVALID_PAGING.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    [HttpGet]
    public async Task<IActionResult> List(
        [FromServices] IQueryHandler<ListCrawlJobsQuery, PageResponse<CrawlJobResponse>> handler,
        CancellationToken ct,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20
    )
    {
        var jobs = await handler.HandleAsync(new(page, pageSize), ct);
        return Ok(ApiResponse<PageResponse<CrawlJobResponse>>.Ok(jobs));
    }

    /// <summary>Searches VBPL for document titles.</summary>
    /// <remarks>Returns a page of results without scheduling a crawl.</remarks>
    /// <response code="200">Matching titles and the total number of results.</response>
    /// <response code="400">Invalid search keyword.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    /// <response code="503">The crawler or VBPL is unavailable.</response>
    [HttpGet("vbpl-search")]
    public async Task<IActionResult> SearchVbpl(
        [FromQuery] string keyword,
        [FromServices] IQueryHandler<SearchVbplQuery, VbplSearchResponse> handler,
        CancellationToken ct,
        [FromQuery] int page = 1
    )
    {
        var results = await handler.HandleAsync(new(keyword, page), ct);
        return Ok(ApiResponse<VbplSearchResponse>.Ok(results));
    }

    /// <summary>Gets one crawl job; poll it every few seconds while it is RUNNING.</summary>
    /// <remarks>
    /// detail.progress is the worker's latest milestone: { stage (SEARCHING, DETAILS, RELATIONS, EXPORTING,
    /// POSTING), done, total, message, updatedAt }. Once finished, detail.result holds the summary or error.
    /// </remarks>
    /// <response code="200">The job.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    /// <response code="404">CRAWL_JOB_NOT_FOUND.</response>
    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Get(
        Guid id,
        [FromServices] IQueryHandler<GetCrawlJobQuery, CrawlJobResponse> handler,
        CancellationToken ct
    )
    {
        var job = await handler.HandleAsync(new(id), ct);
        return Ok(ApiResponse<CrawlJobResponse>.Ok(job));
    }

    /// <summary>Starts a crawl of the selected VBPL documents.</summary>
    /// <remarks>Only the selected IDs are fetched. New content enters the pending review queue.</remarks>
    /// <response code="202">The new job, RUNNING.</response>
    /// <response code="400">Invalid selection or more than 50 documents.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    /// <response code="409">Another crawl is already running.</response>
    [HttpPost("vbpl-selection")]
    public async Task<IActionResult> CrawlSelection(
        CrawlVbplSelectionRequest request,
        [FromServices] ICommandHandler<TriggerCrawlCommand, CrawlJobResponse> handler,
        CancellationToken ct
    )
    {
        var job = await handler.HandleAsync(request.ToCommand(UserId), ct);
        return Accepted(ApiResponse<CrawlJobResponse>.Ok(job));
    }

    /// <summary>Starts a manual crawl; the crawler worker runs it in the background.</summary>
    /// <remarks>
    /// sources: vbpl and/or mof. topN = newest documents per document type (crawler default 3);
    /// all = every matching result (slow). Documents found arrive in the pending queue as PENDING.
    /// </remarks>
    /// <response code="202">The new job, RUNNING.</response>
    /// <response code="400">Invalid body or INVALID_CRAWL_SOURCE.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    /// <response code="409">CRAWL_ALREADY_RUNNING: wait until the running job finishes.</response>
    [HttpPost]
    public async Task<IActionResult> Trigger(
        TriggerCrawlRequest r,
        [FromServices] ICommandHandler<TriggerCrawlCommand, CrawlJobResponse> handler,
        CancellationToken ct
    )
    {
        var job = await handler.HandleAsync(r.ToCommand(UserId), ct);
        return Accepted(ApiResponse<CrawlJobResponse>.Ok(job));
    }

    /// <summary>Cancels a running crawl.</summary>
    /// <remarks>
    /// The job becomes FAILED with result.error "Đã hủy bởi quản trị viên." at once; the worker stops at
    /// its next progress report. Documents it already sent stay in the pending queue.
    /// </remarks>
    /// <response code="200">The job, now FAILED.</response>
    /// <response code="403">Missing the KnowledgeManage permission.</response>
    /// <response code="404">CRAWL_JOB_NOT_FOUND.</response>
    /// <response code="409">CRAWL_JOB_NOT_RUNNING: the job has already finished.</response>
    [HttpPost("{id:guid}/cancel")]
    public async Task<IActionResult> Cancel(
        Guid id,
        [FromServices] ICommandHandler<CancelCrawlJobCommand, CrawlJobResponse> handler,
        CancellationToken ct
    )
    {
        var job = await handler.HandleAsync(new(id, UserId), ct);
        return Ok(ApiResponse<CrawlJobResponse>.Ok(job));
    }
}
