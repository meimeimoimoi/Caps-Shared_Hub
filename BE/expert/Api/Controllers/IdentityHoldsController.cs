using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Expert.Api.DTOs.Requests;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Application.Features.Identity;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Expert.Api.Controllers;

[ApiController, RequirePermission(Permission.ExpertApprove), RequireSessionCheck]
[Route("api/v1/admin/experts/identity-holds/{applicationId:guid}")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class IdentityHoldsController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Lists EV-01 version receipts and case history for one application.</summary>
    /// <remarks>No content, file names, storage keys or access grants.</remarks>
    /// <response code="200">Version history, newest first.</response>
    /// <response code="403">Not an approver or a self-review.</response>
    /// <response code="404">Unknown application.</response>
    [HttpGet]
    public async Task<IActionResult> List(
        Guid applicationId,
        [FromServices]
            IQueryHandler<ListIdentityHoldsQuery, IReadOnlyList<IdentityVersionResponse>> handler,
        CancellationToken ct
    )
    {
        var versions = await handler.HandleAsync(new(UserId, applicationId), ct);
        return Ok(ApiResponse<IReadOnlyList<IdentityVersionResponse>>.Ok(versions));
    }

    /// <summary>Preserves one existing image for the stated reason.</summary>
    /// <remarks>Requires a fresh passkey proof for this request.</remarks>
    /// <response code="200">Hold id.</response>
    /// <response code="400">Invalid reason or hold reference.</response>
    /// <response code="403">Not authorized.</response>
    /// <response code="404">Unknown application or version.</response>
    /// <response code="409">Already erased or already held for this reason.</response>
    [HttpPost("{documentId:guid}"), RequireStaffAction(RequireEnabledPolicy = true)]
    public async Task<IActionResult> Place(
        Guid applicationId,
        Guid documentId,
        [FromBody] IdentityHoldRequest request,
        [FromServices] ICommandHandler<ChangeIdentityHoldCommand, Guid> handler,
        CancellationToken ct
    )
    {
        var id = await handler.HandleAsync(
            new(UserId, applicationId, documentId, null, null, request.Reason),
            ct
        );
        return Ok(ApiResponse<Guid>.Ok(id));
    }

    /// <summary>Releases only the matching hold on one version.</summary>
    /// <remarks>Requires a fresh passkey proof. The sweep rechecks all retention conditions.</remarks>
    /// <response code="200">Released hold id.</response>
    /// <response code="400">Invalid reason or hold reference.</response>
    /// <response code="403">Not authorized.</response>
    /// <response code="404">Unknown application or version.</response>
    /// <response code="409">Hold no longer active or mismatched case.</response>
    [
        HttpPost("{documentId:guid}/{holdId:guid}/release"),
        RequireStaffAction(RequireEnabledPolicy = true)
    ]
    public async Task<IActionResult> Release(
        Guid applicationId,
        Guid documentId,
        Guid holdId,
        [FromBody] IdentityHoldRequest request,
        [FromServices] ICommandHandler<ChangeIdentityHoldCommand, Guid> handler,
        CancellationToken ct
    )
    {
        var id = await handler.HandleAsync(
            new(UserId, applicationId, documentId, request.CaseCode, holdId),
            ct
        );
        return Ok(ApiResponse<Guid>.Ok(id));
    }
}
