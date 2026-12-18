using Caps.Auth.Api.DTOs.Requests;
using Caps.Auth.Application.Features.Users;
using Caps.Common.Api;
using Caps.Common.Application;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Auth.Api.Controllers;

/// <summary>A suspended account's owner explains the suspension through the link in their email.</summary>
[ApiController, Route("api/v1/auth")]
public sealed class AppealsController : ControllerBase
{
    /// <summary>Shows the reason for suspension to the holder of a valid appeal link.</summary>
    /// <response code="200">The suspension reason.</response>
    /// <response code="401">The link is invalid, used or expired.</response>
    /// <response code="409">APPEAL_NOT_ALLOWED.</response>
    [AllowAnonymous, HttpPost("appeal/details"), ResponseCache(NoStore = true)]
    public async Task<IActionResult> Details(
        AppealDetailsRequest r,
        [FromServices] IQueryHandler<GetAppealDetailsQuery, AppealDetails> handler,
        CancellationToken ct
    )
    {
        var details = await handler.HandleAsync(new(r.Token), ct);
        return Ok(ApiResponse<AppealDetails>.Ok(details));
    }

    /// <summary>Sends the owner's explanation of their suspension.</summary>
    /// <remarks>Once per suspension; the link is usable for 7 days. The operations inbox is emailed.</remarks>
    /// <response code="204">Sent.</response>
    /// <response code="400">APPEAL_INVALID.</response>
    /// <response code="401">The link is invalid, used or expired.</response>
    /// <response code="409">APPEAL_NOT_ALLOWED.</response>
    [AllowAnonymous, HttpPost("appeal")]
    public async Task<IActionResult> Submit(
        SubmitAppealRequest r,
        [FromServices] ICommandHandler<SubmitAppealCommand> handler,
        CancellationToken ct
    )
    {
        await handler.HandleAsync(new(r.Token, r.Text), ct);
        return NoContent();
    }
}
