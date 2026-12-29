using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Application.Abstractions;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

/// <summary>Read-only local contract index for system administrators.</summary>
[
    ApiController,
    Route("api/v1/admin/review-cases/signed-register"),
    RequirePermission(Permission.UserManage),
    ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)
]
public sealed class SignedRegisterController(IWebHostEnvironment env) : ControllerBase
{
    /// <summary>Lists completed signatures using identifiers and original versions only.</summary>
    /// <remarks>Development only. Excludes challenges and incomplete records.</remarks>
    /// <response code="200">One page of signing metadata.</response>
    [HttpGet, RequireSessionCheck]
    public async Task<IActionResult> List(
        [FromServices] IQueryHandler<SignedRegisterQuery, SignedRow[]> handler,
        CancellationToken ct,
        [FromQuery, System.ComponentModel.DataAnnotations.Range(1, 1000000)] int page = 1
    )
    {
        if (!env.IsDevelopment())
            return NotFound();
        var rows = await handler.HandleAsync(new(page), ct);
        return Ok(ApiResponse<SignedRow[]>.Ok(rows));
    }
}
