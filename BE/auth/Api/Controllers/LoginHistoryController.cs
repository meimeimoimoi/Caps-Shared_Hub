using Caps.Auth.Application.DTOs.Responses;
using Caps.Auth.Application.Features.AuthenticationLogs;
using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Auth.Api.Controllers;

/// <summary>The signed-in user's own sign-in history (Account settings → Security).</summary>
[ApiController, Authorize(Policy = "AuthSession"), Route("api/v1/users/me/login-history")]
public sealed class LoginHistoryController(ICurrentUser currentUser) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Lists the last 30 days of successful and failed sign-ins.</summary>
    /// <remarks>Newest first, at most 100. Addresses are masked; ports, session ids and reasons are not shown.</remarks>
    /// <response code="200">The entries.</response>
    /// <response code="401">Missing, invalid or revoked access token.</response>
    [HttpGet, RequireSessionCheck]
    public async Task<IActionResult> List(
        [FromServices]
            IQueryHandler<GetMyLoginHistoryQuery, IReadOnlyList<LoginHistoryEntryResponse>> handler,
        CancellationToken ct
    )
    {
        var entries = await handler.HandleAsync(new(UserId), ct);
        return Ok(ApiResponse<IReadOnlyList<LoginHistoryEntryResponse>>.Ok(entries));
    }
}
