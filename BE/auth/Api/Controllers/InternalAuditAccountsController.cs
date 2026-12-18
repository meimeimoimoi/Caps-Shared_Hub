using System.ComponentModel.DataAnnotations;
using Caps.Auth.Application.Features.Users;
using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Auth.Api.Controllers;

/// <summary>Provides minimal account information for sensitive download alerts.</summary>
[ApiController, RequireInternalKey, Route("internal/audit-accounts")]
public sealed class InternalAuditAccountsController : ControllerBase
{
    /// <summary>Returns only the account's display name.</summary>
    /// <response code="200">The display name or null for an unknown account.</response>
    /// <response code="401">The internal service key is missing or invalid.</response>
    [HttpGet("{accountId:guid}/name")]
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

    /// <summary>Checks which requested accounts are active Author/Reviewers.</summary>
    /// <response code="200">Only the matching account IDs.</response>
    /// <response code="400">The candidate batch is invalid or exceeds 100 accounts.</response>
    /// <response code="401">The internal service key is missing or invalid.</response>
    [HttpPost("alert-recipients"), RequestSizeLimit(8192)]
    public async Task<IActionResult> EligibleRecipients(
        [FromBody, Required, MaxLength(100)] Guid[] accountIds,
        [FromServices] IQueryHandler<GetEligibleAuditAlertRecipientsQuery, Guid[]> handler,
        CancellationToken ct
    )
    {
        var eligible = await handler.HandleAsync(new(accountIds), ct);
        Response.Headers.CacheControl = "no-store";
        return Ok(ApiResponse<Guid[]>.Ok(eligible));
    }
}
