using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Checklists;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

/// <summary>The documents a client is asked for when booking a review.</summary>
[ApiController, Authorize, Route("api/v1/review-cases/checklists")]
public sealed class ReviewChecklistsController : ControllerBase
{
    /// <summary>Lists the published checklists, one per document type and tax year.</summary>
    /// <remarks>Match the published template's checklist ID and tax year. Only an explicit opt-out allows no checklist.</remarks>
    /// <response code="200">The checklists (may be empty).</response>
    [HttpGet]
    public async Task<IActionResult> List(
        [FromServices] IQueryHandler<ListReviewChecklistsQuery, ReviewChecklistResponse[]> handler,
        CancellationToken ct
    )
    {
        var checklists = await handler.HandleAsync(new(PublishedOnly: true), ct);
        return Ok(ApiResponse<ReviewChecklistResponse[]>.Ok(checklists));
    }
}
