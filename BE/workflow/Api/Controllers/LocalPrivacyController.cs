using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.Features.Documents;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

/// <summary>
/// Development-only policy editor for synthetic records. System Admins confirm changes after previewing their impact.
/// </summary>
[ApiController, Route("api/v1/admin/review-cases/local-privacy")]
[Authorize, RequireSessionCheck]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class LocalPrivacyController(
    ICurrentUser currentUser,
    IEnumerable<ILocalPrivacyJournal> journals,
    IEnumerable<ILocalRetention> operations,
    IEnumerable<ILocalPrivacyQueries> queries,
    IRealtimeNotifier? realtime = null
) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();
    private ILocalPrivacyJournal Journal =>
        journals.SingleOrDefault() ?? throw CommonErrors.NotFound();

    private ILocalPrivacyQueries Queries => queries.SingleOrDefault() ?? Operations;

    private ILocalRetention Operations =>
        operations.SingleOrDefault() ?? throw CommonErrors.NotFound();

    /// <summary>Lists local receipts and pending erasure counts without exposing the underlying files.</summary>
    [RequirePermission(Permission.ExpertApprove)]
    [HttpGet("operations")]
    public async Task<IActionResult> Dashboard(CancellationToken ct)
    {
        var data = await Queries.DashboardAsync(ct);
        return Ok(new { Data = data });
    }

    /// <summary>Retrieves bounded request metadata only for a delegated local operator.</summary>
    [RequirePermission(Permission.ExpertApprove)]
    [HttpGet("telemetry")]
    public IActionResult Telemetry([FromServices] IEnumerable<FixtureRequestLog> logs)
    {
        if (!Journal.CanOperate(UserId))
        {
            throw CommonErrors.Forbidden();
        }
        var log = logs.SingleOrDefault() ?? throw CommonErrors.NotFound();
        var data = log.Summary();
        return Ok(new { Data = data });
    }

    /// <summary>Runs one guarded fixture maintenance pass.</summary>
    [RequirePermission(Permission.ExpertApprove)]
    [HttpPost("sweep"), RequireStaffAction]
    public async Task<IActionResult> Sweep(CancellationToken ct)
    {
        if (!Journal.CanOperate(UserId))
            throw CommonErrors.Forbidden();
        await Operations.SweepAsync(ct);
        return NoContent();
    }

    /// <summary>Reads the active policy, pending versions and fixture roles.</summary>
    /// <response code="200">Policy snapshot.</response>
    [HttpGet]
    public IActionResult Read() => Ok(new { Data = Journal.Snapshot(UserId) });

    /// <summary>Computes the impact on the local sample inventory.</summary>
    /// <response code="409">Invalid or stale input.</response>
    [RequirePermission(Permission.ExpertApprove)]
    [HttpPost("preview")]
    public Task<IActionResult> Preview(PrivacyPolicy.Proposal input, CancellationToken ct) =>
        Submit(input, true, ct);

    /// <summary>Confirms a previewed version for its scheduled date.</summary>
    /// <response code="409">Invalid or stale input.</response>
    [RequirePermission(Permission.ExpertApprove)]
    [HttpPost("propose"), RequireStaffAction]
    public Task<IActionResult> Propose(PrivacyPolicy.Proposal input, CancellationToken ct) =>
        Submit(input, false, ct);

    private async Task<IActionResult> Submit(
        PrivacyPolicy.Proposal input,
        bool preview,
        CancellationToken ct
    )
    {
        try
        {
            var inventory = input.Retroactive
                ? await Queries.InventoryAsync(input.Key, ct)
                : null;
            var impact = Journal.Propose(UserId, input, preview, inventory, confirm: true);
            if (!preview && realtime != null)
            {
                await realtime.ChangedAsync(
                    "privacy.policy",
                    [],
                    [Permission.ExpertApprove, Permission.PrivacyPolicyApprove],
                    CancellationToken.None
                );
                await realtime.ChangedAsync("privacy.announcement", [], [], CancellationToken.None);
            }
            return Ok(new { Data = impact });
        }
        catch (InvalidOperationException)
        {
            return Conflict();
        }
    }

    public sealed record Decision(int Id, int Version, bool Approve);

    /// <summary>Records an independent decision before the notice period starts.</summary>
    /// <response code="409">Stale, self-approved or insufficient notice.</response>
    [HttpPost("review"), RequirePermission(Permission.PrivacyPolicyApprove)]
    [RequireStaffAction(RequireEnabledPolicy = true)]
    public async Task<IActionResult> Review(Decision input, CancellationToken ct)
    {
        try
        {
            var key = input.Approve
                ? Journal.InventoryForReview(UserId, input.Id, input.Version)
                : null;
            var inventory = key is null ? null : await Queries.InventoryAsync(key, ct);
            Journal.Review(UserId, input.Id, input.Version, input.Approve, inventory);
            if (realtime != null)
            {
                await realtime.ChangedAsync(
                    "privacy.policy",
                    [],
                    [Permission.ExpertApprove, Permission.PrivacyPolicyApprove],
                    CancellationToken.None
                );
                if (input.Approve)
                {
                    await realtime.ChangedAsync(
                        "privacy.announcement",
                        [],
                        [],
                        CancellationToken.None
                    );
                }
            }
            return Ok(new { Data = true });
        }
        catch (InvalidOperationException)
        {
            return Conflict();
        }
    }
}
