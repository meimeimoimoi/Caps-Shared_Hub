using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Api.DTOs.Requests;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Disputes;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

/// <summary>Assignment and original-file requests for an open dispute.</summary>
[ApiController, RequirePermission(Permission.DisputeResolve), RequireSessionCheck]
[Route("api/v1/admin/review-cases/{caseId:guid}/dispute/files")]
public sealed class AdminDisputeFilesController(ICurrentUser currentUser, DisputeFiles files)
    : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Returns only the published raster crop for the staff member assigned to this dispute.</summary>
    [HttpGet("{fileId:guid}/image-preview")]
    public async Task<IActionResult> ImagePreview(Guid caseId, Guid fileId, CancellationToken ct)
    {
        var image = await files.OpenImageAsync(caseId, fileId, UserId, ct);
        Response.Headers.CacheControl = "private, no-store";
        Response.Headers.XContentTypeOptions = "nosniff";
        return new DisputeDownloadResult(image);
    }

    /// <summary>Lists the permitted evidence view or outstanding approvals.</summary>
    [HttpGet]
    public async Task<IActionResult> List(Guid caseId, CancellationToken ct)
    {
        var view = await files.ListAsync(caseId, UserId, ct);
        Response.Headers.CacheControl = "private, no-store";
        return Ok(ApiResponse<DisputeFilesResponse>.Ok(view));
    }

    /// <summary>Claims an unassigned dispute or releases the caller's assignment.</summary>
    [HttpPost("assignment")]
    public async Task<IActionResult> Assignment(
        Guid caseId,
        DisputeAssignmentRequest request,
        CancellationToken ct
    )
    {
        await files.ChangeAssignmentAsync(caseId, UserId, request.Release, ct);
        return NoContent();
    }

    /// <summary>Requests short-lived access to one original.</summary>
    [HttpPost("{fileId:guid}/request")]
    public async Task<IActionResult> RequestOriginal(
        Guid caseId,
        Guid fileId,
        DisputeOriginalRequest request,
        CancellationToken ct
    )
    {
        var id = await files.RequestAsync(caseId, fileId, UserId, request.Reason, ct);
        return Ok(ApiResponse<Guid>.Ok(id));
    }

    /// <summary>Approves an original-file request or revokes a grant.</summary>
    [RequireStaffAction]
    [HttpPost("{fileId:guid}/decision")]
    public async Task<IActionResult> Decide(
        Guid caseId,
        Guid fileId,
        DisputeOriginalDecision request,
        CancellationToken ct
    )
    {
        await files.DecideAsync(caseId, fileId, UserId, request.RequestId, request.Revoke, ct);
        return NoContent();
    }
}
