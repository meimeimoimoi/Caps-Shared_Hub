using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Expert.Api.DTOs.Requests;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Application.Features.Experts;
using Caps.Expert.Application.Features.Fields;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Expert.Api.Controllers;

/// <summary>Experts past final approval, for the System Admin's expert management page.</summary>
[ApiController, RequirePermission(Permission.ExpertApprove)]
[Route("api/v1/admin/experts/managed")]
public sealed class AdminManagedExpertsController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Lists every Expert–Service in APPROVED_FOR_SERVICE or SUSPENDED, newest approval first.</summary>
    /// <remarks>
    /// One row per Expert–Service; id is the qualification id that
    /// POST /api/v1/admin/experts/approvals/{id}/service-access suspends or reinstates. fee and turnaroundHours
    /// are null while the expert has not priced the service. history holds the status changes, newest first;
    /// actor is the expert's name, a reviewer's email, SYSTEM, ADMIN (an admin without a known email) or a user id.
    /// </remarks>
    /// <response code="200">The rows (may be empty).</response>
    /// <response code="401">Missing, invalid or revoked access token.</response>
    /// <response code="403">Missing the ExpertApprove permission.</response>
    [RequireSessionCheck]
    [HttpGet]
    public async Task<IActionResult> List(
        [FromServices]
            IQueryHandler<ListManagedExpertsQuery, IReadOnlyList<ManagedExpertResponse>> handler,
        CancellationToken ct
    )
    {
        var experts = await handler.HandleAsync(new(), ct);
        return Ok(ApiResponse<IReadOnlyList<ManagedExpertResponse>>.Ok(experts));
    }

    /// <summary>Takes one field back from an expert, with a reason only the expert sees.</summary>
    /// <remarks>
    /// For a field approved by mistake or whose certificate was suspended or revoked. Same limits as the expert
    /// removing it: never the last field nor one an approved service needs (suspend the service instead). The
    /// expert is emailed. Requests the expert can no longer review are refunded in full; on an accepted case not
    /// delivered yet the client may stop it with a full refund. Delivered cases are not affected.
    /// </remarks>
    /// <response code="204">The field is off the profile.</response>
    /// <response code="400">FIELD_REVOKE_REASON_REQUIRED or INVALID_FIELD.</response>
    /// <response code="403">Missing the ExpertApprove permission.</response>
    /// <response code="404">EXPERT_NOT_FOUND.</response>
    /// <response code="409">FIELD_CHANGE_NOT_ALLOWED, FIELD_LAST, FIELD_IN_USE or FIELD_CHANGE_PENDING.</response>
    /// <response code="503">SESSION_CHECK_UNAVAILABLE: the session could not be checked.</response>
    [HttpPost("{profileId:guid}/fields/{field}/revoke"), RequireSessionCheck]
    public async Task<IActionResult> RevokeField(
        Guid profileId,
        string field,
        RevokeFieldRequest r,
        [FromServices] ICommandHandler<RevokeFieldCommand> handler,
        CancellationToken ct
    )
    {
        await handler.HandleAsync(r.ToCommand(UserId, profileId, field), ct);
        return NoContent();
    }
}
