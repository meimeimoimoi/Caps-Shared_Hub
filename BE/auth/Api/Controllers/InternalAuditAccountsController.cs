using Caps.Auth.Application.Features.Users;
using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Auth.Api.Controllers;

/// <summary>Resolves the display name used in a sensitive download notice.</summary>
[ApiController, RequireInternalKey, Route("internal/audit-accounts/{accountId:guid}/name")]
public sealed class InternalAuditAccountsController : ControllerBase
{
    /// <summary>Returns only the account's display name.</summary>
    /// <response code="200">The display name or null for an unknown account.</response>
    /// <response code="401">The internal service key is missing or invalid.</response>
    [HttpGet]
    public async Task<IActionResult> Get(
        Guid accountId,
        [FromServices] IQueryHandler<GetAuditAccountNameQuery, string?> handler,
        CancellationToken ct
    )
    {
        var name = await handler.HandleAsync(new(accountId), ct);
        Response.Headers.CacheControl = "no-store";
        return Ok(ApiResponse<string?>.Ok(name));
    }
}
