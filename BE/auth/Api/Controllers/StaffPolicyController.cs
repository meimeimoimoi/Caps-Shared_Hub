using Caps.Auth.Api.DTOs.Requests;
using Caps.Auth.Application.Abstractions.Security;
using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Auth.Api.Controllers;

[ApiController, Route("api/v1/auth/staff-verification/policy")]
public sealed class StaffPolicyController(ICurrentUser currentUser, IStaffPolicy policy)
    : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Returns only the effective mode and revision for internal permission filters.</summary>
    /// <remarks>Outside the gateway API routes. Contains no account or audit data.</remarks>
    /// <response code="200">Effective policy.</response>
    [AllowAnonymous, HttpGet("/internal/staff-policy")]
    public async Task<IActionResult> Internal(CancellationToken ct)
    {
        Response.Headers.CacheControl = "no-store";
        var value = await policy.ReadAsync(ct);
        return Ok(value);
    }

    /// <summary>Reads the current staff passkey setting.</summary>
    /// <remarks>Restricted to user administrators.</remarks>
    /// <response code="200">Current policy revision.</response>
    [HttpGet, RequirePermission(Permission.UserManage), RequireSessionCheck]
    public async Task<IActionResult> Read(CancellationToken ct)
    {
        Response.Headers.CacheControl = "no-store";
        var value = await policy.ReadAsync(ct);
        return Ok(ApiResponse<StaffPolicy>.Ok(value));
    }

    /// <summary>Changes the staff policy and records the administrator and justification.</summary>
    /// <remarks>Disabling an active policy requires a fresh action proof.</remarks>
    /// <response code="204">Policy recorded.</response>
    /// <response code="409">Another administrator updated the policy.</response>
    [HttpPost, RequirePermission(Permission.UserManage), RequireSessionCheck, RequireStaffAction]
    public async Task<IActionResult> Change(
        ChangeStaffPolicyRequest request,
        [FromServices] IStaffPolicyWriter writer,
        CancellationToken ct
    )
    {
        await writer.ChangeAsync(
            UserId,
            request.Enabled!.Value,
            request.Version!.Value,
            request.Reason,
            ct
        );
        return NoContent();
    }
}
