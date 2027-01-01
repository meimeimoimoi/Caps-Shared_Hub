using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Common.Security;
using Caps.Notification.Data;
using Caps.Notification.Entities;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Caps.Notification.Features.AuditLogs;

/// <summary>The audit trail of staff actions across services, for the System Admin.</summary>
[ApiController, Route("api/v1/admin/audit-logs")]
public sealed class AuditLogsController(
    NotificationDbContext db,
    ICurrentUser currentUser,
    IConfiguration configuration,
    TimeProvider clock
) : ControllerBase
{
    private const string AuditConsulted = "SENSITIVE_AUDIT_CONSULTED";

    /// <summary>Lists audit entries, newest first.</summary>
    /// <remarks>
    /// Every filter is optional and they combine. entityType and entityId find the history of one record (for
    /// example USER and the account id); actorUserId finds what one staff member did; action and service match
    /// exactly, ignoring case. from and to bound the time (from inclusive, to exclusive). page starts at 1;
    /// pageSize defaults to 20 and is at most 100.
    /// </remarks>
    /// <response code="200">The page with the total number of matching entries.</response>
    /// <response code="400">A filter is out of range, or from is not before to.</response>
    /// <response code="401">Missing, invalid or revoked access token.</response>
    /// <response code="403">Missing the AuditLogRead permission.</response>
    [HttpGet]
    [RequirePermission(Permission.AuditLogRead), RequireSessionCheck]
    public async Task<IActionResult> List(
        CancellationToken ct,
        [FromQuery, MaxLength(64)] string? entityType = null,
        [FromQuery] Guid? entityId = null,
        [FromQuery] Guid? actorUserId = null,
        [FromQuery, MaxLength(64)] string? action = null,
        [FromQuery, MaxLength(32)] string? service = null,
        [FromQuery] DateTimeOffset? from = null,
        [FromQuery] DateTimeOffset? to = null,
        [FromQuery, Range(1, int.MaxValue)] int page = 1,
        [FromQuery, Range(1, 100)] int pageSize = 20,
        [FromQuery] bool oldestFirst = false
    )
    {
        Response.Headers.CacheControl = "private, no-store";
        var canInvestigate = User.HasClaim("permission", Permission.AuthenticationLogInvestigate.ToString());
        var query = db
            .AuditLogs.AsNoTracking()
            .Where(x =>
                x.Action != SensitiveAuditPolicy.Access
                && x.Action != SensitiveAuditPolicy.DownloadAlert
                && x.Action != AuditConsulted
                && (
                    !x.Action.StartsWith("AUTHENTICATION_LOG_")
                    || (
                        canInvestigate
                        && x.Service == "auth"
                        && (
                            (x.EntityType == "AUTHENTICATION_LOG" && x.Action == "AUTHENTICATION_LOG_INVESTIGATED")
                            || (x.EntityType == "USER" && (x.Action == "AUTHENTICATION_LOG_HELD"
                                || x.Action == "AUTHENTICATION_LOG_HOLD_RELEASED"))
                        )
                    )
                )
            );
        return await ListAsync(
            query,
            entityType,
            entityId,
            actorUserId,
            action,
            service,
            from,
            to,
            page,
            pageSize,
            false,
            oldestFirst,
            ct
        );
    }

    /// <summary>Lists access events for cases within the caller's current dispute audit scope.</summary>
    /// <remarks>Record, actor and alert filters further narrow the authorized case scope.</remarks>
    /// <response code="403">The caller has no applicable audit scope or the case is outside that scope.</response>
    /// <response code="503">Workflow could not confirm the current scope.</response>
    [HttpGet("sensitive")]
    [RequirePermission(Permission.SensitiveAuditRead), RequireSessionCheck]
    [RequireStaffAction(RequireEnabledPolicy = true)]
    public async Task<IActionResult> Sensitive(
        [FromServices] DisputeAuditScope disputeScope,
        [FromQuery] Guid? entityId = null,
        [FromQuery] Guid? actorUserId = null,
        [FromQuery] Guid? alertId = null,
        [FromQuery] string? purpose = null,
        [FromQuery] DateTimeOffset? from = null,
        [FromQuery] DateTimeOffset? to = null,
        [FromQuery, Range(1, 1000000)] int page = 1,
        [FromQuery, Range(1, 100)] int pageSize = 20,
        [FromQuery] bool oldestFirst = false,
        CancellationToken ct = default
    )
    {
        var investigator = currentUser.RequireUserId();
        var assigned = configuration.GetSection("SensitiveAudit:Investigators").GetChildren();
        if (!assigned.Any(value => Guid.TryParse(value.Value, out var id) && id == investigator))
        {
            return Forbid();
        }
        if (
            purpose is not ("DISPUTE" or "ALERT" or "ACCESS_REVIEW")
            || (entityId is null && actorUserId is null && alertId is null)
        )
        {
            return BadRequest();
        }

        Response.Headers.CacheControl = "private, no-store";
        var caseIds = await disputeScope.GetAsync(
            investigator,
            Request.Headers.Authorization.ToString(),
            ct
        );
        if (caseIds is null)
        {
            return StatusCode(StatusCodes.Status503ServiceUnavailable);
        }
        if (
            caseIds.Length == 0
            || (entityId is Guid requestedCase && !caseIds.Contains(requestedCase))
        )
        {
            return Forbid();
        }

        var query = db
            .AuditLogs.AsNoTracking()
            .Where(x =>
                x.Action == SensitiveAuditPolicy.Access
                && x.Service == "workflow"
                && x.EntityType == "REVIEW_CASE"
                && caseIds.Contains(x.EntityId)
            );
        if (alertId is Guid alert)
        {
            var record = await db
                .AuditLogs.AsNoTracking()
                .SingleOrDefaultAsync(
                    x => x.Id == alert && x.Action == SensitiveAuditPolicy.DownloadAlert,
                    ct
                );
            query = RestrictToAlert(query, record);
        }
        var result = await ListAsync(
            query,
            null,
            entityId,
            actorUserId,
            null,
            null,
            from,
            to,
            page,
            pageSize,
            true,
            oldestFirst,
            ct
        );
        db.AuditLogs.Add(
            AuditLog.Record(
                UuidV7.NewGuid(),
                "notification",
                "SENSITIVE_AUDIT",
                alertId ?? entityId ?? actorUserId!.Value,
                AuditConsulted,
                investigator,
                JsonSerializer.Serialize(
                    new
                    {
                        entityId,
                        actorUserId,
                        alertId,
                        purpose,
                        resultCode = (result as ObjectResult)?.StatusCode,
                        from,
                        to,
                        page,
                        pageSize,
                    }
                ),
                clock.GetUtcNow()
            )
        );
        await db.SaveChangesAsync(ct);
        return result;
    }

    private static IQueryable<AuditLog> RestrictToAlert(IQueryable<AuditLog> query, AuditLog? alert)
    {
        if (alert is not { ActorUserId: Guid actor, Detail: { } detail })
        {
            return query.Where(_ => false);
        }

        // Older alerts do not identify their delivery window. Do not guess one from the alert creation time.
        using var document = JsonDocument.Parse(detail);
        var data = document.RootElement;
        if (
            data.ValueKind != JsonValueKind.Object
            || !data.TryGetProperty("windowStart", out var start)
            || !data.TryGetProperty("windowEnd", out var end)
            || start.ValueKind != JsonValueKind.String
            || end.ValueKind != JsonValueKind.String
            || !start.TryGetDateTimeOffset(out var from)
            || !end.TryGetDateTimeOffset(out var to)
            || from > to
        )
        {
            return query.Where(_ => false);
        }

        return query.Where(row =>
            row.ActorUserId == actor && row.CreatedAt >= from && row.CreatedAt <= to
        );
    }

    private async Task<IActionResult> ListAsync(
        IQueryable<AuditLog> query,
        string? entityType,
        Guid? entityId,
        Guid? actorUserId,
        string? action,
        string? service,
        DateTimeOffset? from,
        DateTimeOffset? to,
        int page,
        int pageSize,
        bool fullDetail,
        bool oldestFirst,
        CancellationToken ct
    )
    {
        if (from >= to || (long)(page - 1) * pageSize > int.MaxValue)
        {
            throw new AppException(
                ErrorType.Validation,
                CommonErrors.Codes.ValidationFailed,
                "from must be before to."
            );
        }

        if (!string.IsNullOrWhiteSpace(entityType))
        {
            var type = entityType.Trim().ToUpperInvariant();
            query = query.Where(x => x.EntityType == type);
        }
        if (entityId is Guid id)
            query = query.Where(x => x.EntityId == id);
        if (actorUserId is Guid actor)
            query = query.Where(x => x.ActorUserId == actor);
        if (!string.IsNullOrWhiteSpace(action))
        {
            var name = action.Trim().ToUpperInvariant();
            query = query.Where(x => x.Action == name);
        }
        if (!string.IsNullOrWhiteSpace(service))
        {
            var source = service.Trim().ToLowerInvariant();
            query = query.Where(x => x.Service == source);
        }
        if (from is DateTimeOffset start)
            query = query.Where(x => x.CreatedAt >= start);
        if (to is DateTimeOffset end)
            query = query.Where(x => x.CreatedAt < end);

        var total = await query.CountAsync(ct);
        var ordered = oldestFirst
            ? query.OrderBy(x => x.CreatedAt).ThenBy(x => x.Id)
            : query.OrderByDescending(x => x.CreatedAt).ThenByDescending(x => x.Id);
        var rows = await ordered
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(ct);
        var items = rows.Select(x => new AuditLogResponse(
                x.Id,
                x.Service,
                x.EntityType,
                x.EntityId,
                x.Action,
                x.ActorUserId,
                // The general list never returns the raw detail (FIX-06 4C); the sensitive tab needs its own fields
                fullDetail
                    ? x.Detail == null
                        ? null
                        : ActivityDetail.AccessFields(x.Detail)
                    : x.Action.StartsWith("AUTHENTICATION_LOG_", StringComparison.Ordinal)
                        ? ActivityDetail.AuthenticationResult(x.Action, x.Detail)
                        : ActivityDetail.Safe(x.Detail),
                x.CreatedAt
            ))
            .ToArray();
        var result = new AuditLogPageResponse(items, page, pageSize, total);
        return Ok(ApiResponse<AuditLogPageResponse>.Ok(result));
    }
}
