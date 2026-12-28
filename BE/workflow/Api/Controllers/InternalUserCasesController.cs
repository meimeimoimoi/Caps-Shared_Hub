using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.ReviewCases;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

/// <summary>Review cases of one account, read by the expert service before an expert application is sent.</summary>
[ApiController, RequireInternalKey, Route("internal/users/{userId:guid}/open-cases")]
public sealed class InternalUserCasesController : ControllerBase
{
    /// <summary>Counts the user's open review cases, as the client and as the expert.</summary>
    /// <remarks>Open = from booking until the case ends, disputes included (the same count staff read before a lock);
    /// as the client, a case with a running compensation claim also counts.</remarks>
    /// <param name="userId">The account.</param>
    /// <param name="handler">Query handler counting the cases.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <response code="200">Open cases as the client and as the expert.</response>
    /// <response code="401">INTERNAL_KEY_INVALID.</response>
    [HttpGet]
    public async Task<IActionResult> Count(
        Guid userId,
        [FromServices] IQueryHandler<CountOpenCasesQuery, OpenCaseCountResponse> handler,
        CancellationToken ct
    )
    {
        var count = await handler.HandleAsync(new(userId), ct);
        return Ok(ApiResponse<OpenCaseCountResponse>.Ok(count));
    }
}
