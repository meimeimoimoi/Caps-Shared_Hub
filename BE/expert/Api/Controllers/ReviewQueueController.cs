using System.ComponentModel.DataAnnotations;
using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Application.Features.Reviews;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Expert.Api.Controllers;

/// <summary>
/// The reviewer's work queue across eligibility applications and service qualifications, paged and
/// counted in the database. The per-status lists under /applications and /qualifications stay for older clients.
/// </summary>
[ApiController, RequirePermission(Permission.ExpertReview)]
[Route("api/v1/admin/experts/review-queue")]
public sealed class ReviewQueueController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Lists one page of the queue, oldest submission first.</summary>
    /// <remarks>
    /// Repeat applicationStatus and qualificationStatus to include several statuses; leave one out to skip that
    /// kind of record (e.g. only qualificationStatus for the competency queue). q matches a record reference
    /// or a qualification service. claim keeps MINE (held by the caller), UNCLAIMED (held by
    /// nobody, expired claims included), ALL, or by default MINE_OR_UNCLAIMED. Rows include only the claim state.
    /// Opening the queue also records the caller as a reviewer a System Admin can hand reviews to.
    /// sortBy accepts submittedAt or waiting; omitted values keep the queue's default order.
    /// sortDescending reverses the chosen column before pagination.
    /// </remarks>
    /// <response code="200">The page with the total number of matching records.</response>
    /// <response code="400">INVALID_PAGING.</response>
    /// <response code="403">Missing the ExpertReview permission.</response>
    [HttpGet]
    public async Task<IActionResult> List(
        [FromServices] IQueryHandler<SearchReviewQueueQuery, ReviewQueuePageResponse> handler,
        [FromServices] ICommandHandler<RecordReviewerCommand> recorder,
        CancellationToken ct,
        [FromQuery] string[]? applicationStatus = null,
        [FromQuery] string[]? qualificationStatus = null,
        [FromQuery, MaxLength(SearchReviewQueueHandler.MaxSearchLength)] string? q = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 10,
        [FromQuery, MaxLength(32)] string? claim = null,
        [FromQuery, MaxLength(32)] string? sortBy = null,
        [FromQuery] bool sortDescending = false
    )
    {
        await recorder.HandleAsync(new(UserId, currentUser.Email), ct);
        var query = new SearchReviewQueueQuery(
            applicationStatus ?? [],
            qualificationStatus ?? [],
            q,
            page,
            pageSize,
            UserId,
            claim,
            sortBy,
            sortDescending,
            ReviewerPreview: true
        );
        var queue = await handler.HandleAsync(query, ct);
        var preview = new ReviewerQueuePageResponse(
            queue.Items.Select(ReviewerQueueRowResponse.From).ToArray(),
            queue.Page,
            queue.PageSize,
            queue.Total,
            queue.SlaDays
        );
        return Ok(ApiResponse<ReviewerQueuePageResponse>.Ok(preview));
    }

    /// <summary>Counts applications and qualifications per status.</summary>
    /// <remarks>
    /// For tab counts and sidebar badges; no records are returned. availableApplications and
    /// availableQualifications only count what the caller holds or nobody holds.
    /// </remarks>
    /// <response code="200">Counts keyed by status.</response>
    /// <response code="403">Missing the ExpertReview permission.</response>
    [HttpGet("counts")]
    public async Task<IActionResult> Counts(
        [FromServices] IQueryHandler<CountReviewQueueQuery, ReviewQueueCountsResponse> handler,
        CancellationToken ct
    )
    {
        var counts = await handler.HandleAsync(new CountReviewQueueQuery(UserId), ct);
        return Ok(ApiResponse<ReviewQueueCountsResponse>.Ok(counts));
    }
}
