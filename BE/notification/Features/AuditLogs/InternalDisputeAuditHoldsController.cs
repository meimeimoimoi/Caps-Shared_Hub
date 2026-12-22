using Caps.Common.Api;
using Caps.Common.Security;
using Caps.Notification.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Caps.Notification.Features.AuditLogs;

/// <summary>Checks which dispute access records are covered by Workflow's current hold.</summary>
[ApiController, RequireInternalKey, Route("internal/dispute-audit-holds/{caseId:guid}")]
public sealed class InternalDisputeAuditHoldsController(
    DisputeAuditHoldClient source,
    NotificationDbContext db
) : ControllerBase
{
    /// <summary>Reports the case hold and the number of matching access records without returning their contents.</summary>
    /// <response code="200">The hold decision and matching record count. An unknown decision requires retention.</response>
    /// <response code="401">The internal service key is missing or invalid.</response>
    [HttpGet]
    public async Task<IActionResult> Get(Guid caseId, CancellationToken ct)
    {
        var hold = await source.GetAsync(caseId, ct);
        var records = await db.AuditLogs.CountAsync(
            row =>
                row.EntityId == caseId
                && row.Service == "workflow"
                && row.EntityType == "REVIEW_CASE"
                && row.Action == SensitiveAuditPolicy.Access,
            ct
        );
        Response.Headers.CacheControl = "no-store";
        return Ok(ApiResponse<AuditHoldResponse>.Ok(new(hold ?? true, hold.HasValue, records)));
    }

    public sealed record AuditHoldResponse(bool Held, bool Confirmed, int MatchingRecords);

    /// <summary>Returns only event IDs and timestamps for reconciliation by case.</summary>
    /// <response code="200">The case-scoped inventory. An incomplete inventory cannot be confirmed.</response>
    [HttpGet("inventory")]
    public async Task<IActionResult> Inventory(Guid caseId, CancellationToken ct)
    {
        const int limit = 100;
        var rows = await db
            .AuditLogs.AsNoTracking()
            .Where(row =>
                row.EntityId == caseId
                && row.Service == "workflow"
                && row.EntityType == "REVIEW_CASE"
                && row.Action == SensitiveAuditPolicy.Access
            )
            .OrderBy(row => row.Id)
            .Select(row => new { EventId = row.Id, At = row.CreatedAt })
            .Take(limit + 1)
            .ToArrayAsync(ct);
        Response.Headers.CacheControl = "no-store";
        return Ok(
            new
            {
                CaseId = caseId,
                Complete = rows.Length <= limit,
                Events = rows.Take(limit),
            }
        );
    }
}
