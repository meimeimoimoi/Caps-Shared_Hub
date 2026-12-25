using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Api.DTOs.Requests;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Templates;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

/// <summary>Read-only review of submitted templates and their supporting documents.</summary>
[ApiController, RequirePermission(Permission.TemplateApprove)]
[Route("api/v1/admin/templates/approvals")]
public sealed class AdminReviewChecklistsController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Lists submitted templates.</summary>
    /// <remarks>Excludes unsubmitted drafts and completed decisions.</remarks>
    /// <response code="200">The pending queue.</response>
    /// <response code="403">Missing TemplateApprove.</response>
    [HttpGet]
    public async Task<IActionResult> List(
        [FromServices]
            IQueryHandler<ListAdminTemplatesQuery, AdminTemplateSummaryResponse[]> handler,
        CancellationToken ct
    )
    {
        var queue = await handler.HandleAsync(new(PendingOnly: true), ct);
        return Ok(ApiResponse<AdminTemplateSummaryResponse[]>.Ok(queue));
    }

    /// <summary>Lists versions already approved.</summary>
    /// <remarks>Newest decision first; the version users draft from is PUBLISHED, replaced ones DEPRECATED.</remarks>
    /// <response code="200">The approved versions.</response>
    /// <response code="403">Missing TemplateApprove.</response>
    [HttpGet("approved")]
    public async Task<IActionResult> ListApproved(
        [FromServices]
            IQueryHandler<ListApprovedTemplatesQuery, ApprovedTemplateResponse[]> handler,
        CancellationToken ct
    )
    {
        var approved = await handler.HandleAsync(new(), ct);
        return Ok(ApiResponse<ApprovedTemplateResponse[]>.Ok(approved));
    }

    /// <summary>Views the exact submission including schema, fields and checklist.</summary>
    /// <remarks>Send its revision back with the decision.</remarks>
    /// <response code="200">The pending version.</response>
    /// <response code="409">No longer pending.</response>
    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Get(
        Guid id,
        [FromServices] IQueryHandler<GetAdminTemplateQuery, AdminTemplateResponse> handler,
        CancellationToken ct
    )
    {
        var detail = await handler.HandleAsync(new(id, PendingOnly: true), ct);
        return Ok(ApiResponse<AdminTemplateResponse>.Ok(detail));
    }

    /// <summary>Previews the submitted sample file.</summary>
    /// <remarks>Only the reviewed revision may be viewed.</remarks>
    /// <response code="200">Word file.</response>
    /// <response code="404">File missing.</response>
    /// <response code="409">Submission changed.</response>
    [HttpGet("{id:guid}/versions/{versionId:guid}/file")]
    public async Task<IActionResult> OpenFile(
        Guid id,
        Guid versionId,
        [FromQuery] Guid revision,
        [FromServices] IQueryHandler<OpenAdminTemplateFileQuery, AttachmentFile> handler,
        CancellationToken ct
    )
    {
        var file = await handler.HandleAsync(new(id, versionId, revision), ct);
        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers.CacheControl = "private, no-store";
        return File(file.Content, file.ContentType, file.FileName);
    }

    /// <summary>Approves and publishes a submission or rejects it with a reason.</summary>
    /// <remarks>APPROVE or REJECT only. Makers cannot decide their own submissions.</remarks>
    /// <response code="200">Decided version.</response>
    /// <response code="400">Invalid decision or missing rejection reason.</response>
    /// <response code="403">Missing TemplateApprove or self-approval.</response>
    /// <response code="404">TEMPLATE_FILE_NOT_FOUND: a submission sent before the Word layout was required.</response>
    /// <response code="409">Stale or already decided submission.</response>
    [HttpPost("{id:guid}/decision"), RequireSessionCheck]
    public async Task<IActionResult> Decide(
        Guid id,
        TemplateDecisionRequest request,
        [FromServices] ICommandHandler<DecideTemplateCommand, TemplateVersionResponse> handler,
        CancellationToken ct
    )
    {
        var version = await handler.HandleAsync(
            new(UserId, id, request.ExpectedRevision, request.Decision, request.Reason),
            ct
        );
        return Ok(ApiResponse<TemplateVersionResponse>.Ok(version));
    }
}
