using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Application.Features.Disputes;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

/// <summary>Reports the current hold decision for the Notification service.</summary>
[ApiController, RequireInternalKey, Route("internal/dispute-audit-holds/{caseId:guid}")]
public sealed class InternalDisputeAuditHoldsController(IConfiguration configuration)
    : ControllerBase
{
    /// <summary>Checks the current dispute status and configured case holds. This operation is read-only.</summary>
    /// <response code="200">Whether the audit records are held for the requested case.</response>
    /// <response code="401">The internal service key is missing or invalid.</response>
    [HttpGet]
    public async Task<IActionResult> Get(
        Guid caseId,
        [FromServices] IQueryHandler<GetDisputeAuditHoldQuery, bool> handler,
        CancellationToken ct
    )
    {
        var configuredHold = configuration
            .GetSection("SensitiveAudit:HeldRecordIds")
            .GetChildren()
            .Any(entry => !Guid.TryParse(entry.Value, out var id) || id == caseId);
        var held = await handler.HandleAsync(new(caseId, configuredHold), ct);
        Response.Headers.CacheControl = "no-store";
        return Ok(ApiResponse<bool>.Ok(held));
    }
}
