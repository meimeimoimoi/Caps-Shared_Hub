using System.ComponentModel.DataAnnotations;
using Caps.Auth.Api.DTOs.Requests;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Auth.Application.Features.AuthenticationLogs;
using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Auth.Api.Controllers;

/// <summary>
/// The authentication log (sign-ins, failed sign-ins, sign-outs, revoked sessions): a masked list for the
/// System Admin, and full entries plus erasure holds for designated investigators.
/// </summary>
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
[ApiController, Route("api/v1/admin/users/authentication-logs")]
public sealed class AdminAuthenticationLogsController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Lists entries, newest first, with masked addresses.</summary>
    /// <remarks>
    /// Every filter is optional: userId, search (partial name or email), eventType,
    /// from (inclusive) and to (exclusive). Addresses keep only their first half; source ports, session
    /// references and trace ids are not returned. page starts at 1; pageSize defaults to 20 and is at most 100.
    /// </remarks>
    /// <response code="200">The page with the total number of matching entries.</response>
    /// <response code="400">A filter or the paging is out of range.</response>
    /// <response code="401">Missing, invalid or revoked access token.</response>
    /// <response code="403">Missing the AuthenticationLogRead permission.</response>
    /// <response code="503">SESSION_CHECK_UNAVAILABLE: the session could not be checked.</response>
    [HttpGet, RequirePermission(Permission.AuthenticationLogRead), RequireSessionCheck]
    public async Task<IActionResult> List(
        [FromServices]
            IQueryHandler<ListAuthenticationLogsQuery, AuthenticationLogPageResponse> handler,
        CancellationToken ct,
        [FromQuery] Guid? userId = null,
        [FromQuery, MaxLength(32)] string? eventType = null,
        [FromQuery] DateTimeOffset? from = null,
        [FromQuery] DateTimeOffset? to = null,
        [FromQuery, Range(1, int.MaxValue)] int page = 1,
        [FromQuery, Range(1, 100)] int pageSize = 20,
        [FromQuery, MaxLength(256)] string? search = null,
        [FromQuery] bool oldestFirst = false,
        [FromQuery, MaxLength(16)] string? sortBy = null
    )
    {
        if (from >= to || (long)(page - 1) * pageSize > int.MaxValue)
            return BadRequest();
        if (sortBy is not (null or "time" or "name" or "email"))
            return BadRequest();
        if (sortBy is ("name" or "email") && !User.HasClaim("permission", Permission.UserManage.ToString()))
            return Forbid();
        var entries = await handler.HandleAsync(
            new(userId, eventType, from, to, page, pageSize, search?.Trim(), oldestFirst, sortBy),
            ct
        );
        return Ok(ApiResponse<AuthenticationLogPageResponse>.Ok(entries));
    }

    /// <summary>Shows one event and its account's active holds to a designated investigator.</summary>
    /// <remarks>
    /// Only the requested entry's address and source port are disclosed. Only accounts listed
    /// in Auth:AuthenticationLogInvestigators may call it, each time with a fresh passkey and a reason of at
    /// least 10 characters; the consultation and its reason are written to the audit trail.
    /// </remarks>
    /// <response code="200">The selected event origin and any active account holds.</response>
    /// <response code="400">ADMIN_REASON_TOO_SHORT or invalid input.</response>
    /// <response code="401">Missing, invalid or revoked access token.</response>
    /// <response code="403">Missing AuthenticationLogInvestigate, not a designated investigator, or no fresh passkey.</response>
    /// <response code="503">Passkey verification is off, or the session could not be checked.</response>
    /// <response code="404">The selected entry no longer exists.</response>
    [
        HttpPost("investigations"),
        RequirePermission(Permission.AuthenticationLogInvestigate),
        RequireSessionCheck,
        RequireStaffAction(RequireEnabledPolicy = true)
    ]
    public async Task<IActionResult> Investigate(
        InvestigateAuthenticationLogsRequest r,
        [FromServices]
            ICommandHandler<
            InvestigateAuthenticationLogsCommand,
            AuthenticationLogInvestigationResponse
        > handler,
        CancellationToken ct
    )
    {
        var result = await handler.HandleAsync(new(UserId, r.EntryId!.Value, r.Reason), ct);
        return Ok(ApiResponse<AuthenticationLogInvestigationResponse>.Ok(result));
    }

    /// <summary>Stops the 12-month erasure of one account's entries.</summary>
    /// <remarks>
    /// For an open investigation, a dispute or a legal request. The reason (at least 10 characters) is kept on
    /// the hold and in the audit trail. Erasure resumes when the account's last hold is released.
    /// </remarks>
    /// <response code="200">The new hold.</response>
    /// <response code="400">ADMIN_REASON_TOO_SHORT or invalid input.</response>
    /// <response code="401">Missing, invalid or revoked access token.</response>
    /// <response code="403">Missing AuthenticationLogInvestigate, not a designated investigator, or no fresh passkey.</response>
    /// <response code="503">Passkey verification is off, or the session could not be checked.</response>
    [
        HttpPost("holds"),
        RequirePermission(Permission.AuthenticationLogInvestigate),
        RequireSessionCheck,
        RequireStaffAction(RequireEnabledPolicy = true)
    ]
    public async Task<IActionResult> PlaceHold(
        PlaceAuthenticationLogHoldRequest r,
        [FromServices]
            ICommandHandler<
            PlaceAuthenticationLogHoldCommand,
            AuthenticationLogHoldResponse
        > handler,
        CancellationToken ct
    )
    {
        var hold = await handler.HandleAsync(new(UserId, r.UserId, r.Reason), ct);
        return Ok(ApiResponse<AuthenticationLogHoldResponse>.Ok(hold));
    }

    /// <summary>Releases a hold.</summary>
    /// <remarks>Releasing an already released hold changes nothing. The release is written to the audit trail.</remarks>
    /// <response code="200">The hold, now released.</response>
    /// <response code="401">Missing, invalid or revoked access token.</response>
    /// <response code="403">Missing AuthenticationLogInvestigate, not a designated investigator, or no fresh passkey.</response>
    /// <response code="404">No hold with this id.</response>
    /// <response code="503">Passkey verification is off, or the session could not be checked.</response>
    [
        HttpPost("holds/{holdId:guid}/release"),
        RequirePermission(Permission.AuthenticationLogInvestigate),
        RequireSessionCheck,
        RequireStaffAction(RequireEnabledPolicy = true)
    ]
    public async Task<IActionResult> ReleaseHold(
        Guid holdId,
        [FromServices]
            ICommandHandler<
            ReleaseAuthenticationLogHoldCommand,
            AuthenticationLogHoldResponse
        > handler,
        CancellationToken ct
    )
    {
        var hold = await handler.HandleAsync(new(UserId, holdId), ct);
        return Ok(ApiResponse<AuthenticationLogHoldResponse>.Ok(hold));
    }
}
