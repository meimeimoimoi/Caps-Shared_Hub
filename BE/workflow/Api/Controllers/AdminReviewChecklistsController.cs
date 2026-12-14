using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Api.DTOs.Requests;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Checklists;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

/// <summary>Management of the documents clients are asked for, by system administrators.</summary>
[ApiController, RequirePermission(Permission.PricingManage)]
[Route("api/v1/admin/review-cases/checklists")]
public sealed class AdminReviewChecklistsController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Lists every checklist version, drafts included.</summary>
    /// <remarks>By document type, newest tax year and version first.</remarks>
    /// <response code="200">The checklists (may be empty).</response>
    /// <response code="403">Missing the PricingManage permission.</response>
    [HttpGet]
    public async Task<IActionResult> List(
        [FromServices] IQueryHandler<ListReviewChecklistsQuery, ReviewChecklistResponse[]> handler,
        CancellationToken ct
    )
    {
        var checklists = await handler.HandleAsync(new(PublishedOnly: false), ct);
        return Ok(ApiResponse<ReviewChecklistResponse[]>.Ok(checklists));
    }

    /// <summary>Saves the rows of a document type and tax year as a draft.</summary>
    /// <remarks>
    /// While the newest version is a draft it is overwritten; after it is published, a new draft version (N+1) is
    /// started. Clients only see published versions.
    /// </remarks>
    /// <response code="200">The saved draft.</response>
    /// <response code="400">CHECKLIST_INVALID: unknown type or year, or a row breaks a rule.</response>
    /// <response code="403">Missing the PricingManage permission.</response>
    [HttpPost]
    public async Task<IActionResult> Save(
        SaveReviewChecklistDraftRequest r,
        [FromServices]
            ICommandHandler<SaveReviewChecklistDraftCommand, ReviewChecklistResponse> handler,
        CancellationToken ct
    )
    {
        var draft = await handler.HandleAsync(r.ToCommand(UserId), ct);
        return Ok(ApiResponse<ReviewChecklistResponse>.Ok(draft));
    }

    /// <summary>Publishes a draft so clients fill it in from now on.</summary>
    /// <remarks>The previously published version becomes DEPRECATED.</remarks>
    /// <response code="200">The published checklist.</response>
    /// <response code="400">CHECKLIST_INVALID: no row is REQUIRED.</response>
    /// <response code="403">Missing the PricingManage permission.</response>
    /// <response code="404">CHECKLIST_NOT_FOUND.</response>
    /// <response code="409">CHECKLIST_NO_DRAFT: this version is already published or retired.</response>
    [HttpPost("{id:guid}/publish")]
    public async Task<IActionResult> Publish(
        Guid id,
        [FromServices]
            ICommandHandler<PublishReviewChecklistCommand, ReviewChecklistResponse> handler,
        CancellationToken ct
    )
    {
        var checklist = await handler.HandleAsync(new(UserId, id), ct);
        return Ok(ApiResponse<ReviewChecklistResponse>.Ok(checklist));
    }
}
