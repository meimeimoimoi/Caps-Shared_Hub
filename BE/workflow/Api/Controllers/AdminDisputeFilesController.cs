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

    /// <summary>Lists originals only while the caller has active access.</summary>
    [HttpGet]
    public async Task<IActionResult> List(Guid caseId, CancellationToken ct)
    {
        var view = await files.ListAsync(caseId, UserId, StaffVerification.Scope(User), ct);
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

    /// <summary>Unlocks originals for this session in the assigned dispute for 15 minutes.</summary>
    [RequireStaffAction(RequireEnabledPolicy = true)]
    [HttpPost("unlock")]
    public async Task<IActionResult> Unlock(Guid caseId, CancellationToken ct)
    {
        await files.UnlockAsync(caseId, UserId, StaffVerification.Scope(User), ct);
        return NoContent();
    }
}
