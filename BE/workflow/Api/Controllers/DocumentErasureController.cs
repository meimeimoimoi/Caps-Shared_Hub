using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Application.Abstractions.Documents;
using Microsoft.AspNetCore.Mvc;
using static Caps.Workflow.Application.Features.Documents.DocumentErasure;

namespace Caps.Workflow.Api.Controllers;

/// <summary>Requests and checks document erasure for the authenticated owner.</summary>
[ApiController, Route("api/v1/documents/{id:guid}/erasure"), RequireSessionCheck]
[RequirePermission(Permission.BusinessRead), RequirePermission(Permission.BusinessWrite)]
public sealed class DocumentErasureController(
    ICurrentUser currentUser,
    IEnumerable<IBusinessErasure> services,
    IRealtimeNotifier? realtime = null
) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();
    private IBusinessErasure Erasure => services.SingleOrDefault() ?? throw CommonErrors.NotFound();

    /// <summary>Reports whether the current host supports owner erasure requests.</summary>
    /// <response code="200">Whether erasure is enabled.</response>
    [HttpGet("~/api/v1/documents/erasure-enabled")]
    public IActionResult Enabled() => Ok(new { enabled = services.Any() });

    private async Task NotifyQueueAsync()
    {
        if (realtime != null)
        {
            await realtime.ChangedAsync(
                "privacy.erasure",
                [UserId],
                [Permission.ExpertApprove],
                CancellationToken.None
            );
        }
    }

    /// <summary>Returns the retention window for a local draft owned by the caller.</summary>
    /// <response code="404">Not an eligible draft.</response>
    [HttpGet("draft"), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> Draft(Guid id, CancellationToken ct)
    {
        var state = await Erasure.DraftAsync(id, UserId, false, ct);
        return Ok(state);
    }

    /// <summary>Extends the current draft window without modifying its content.</summary>
    /// <response code="409">Renewal is disabled or the draft has expired.</response>
    [HttpPost("draft/renew")]
    public async Task<IActionResult> RenewDraft(Guid id, CancellationToken ct)
    {
        var state = await Erasure.DraftAsync(id, UserId, true, ct);
        return Ok(state);
    }

    /// <summary>Checks whether the owner can delete a private draft directly.</summary>
    /// <remarks>The delete action checks eligibility again under lock.</remarks>
    /// <response code="200">The permitted deletion path.</response>
    /// <response code="404">Document unavailable to the caller.</response>
    [HttpGet("eligibility"), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> Eligibility(Guid id, CancellationToken ct)
    {
        var direct = await Erasure.CanDeleteDirectlyAsync(id, UserId, ct);
        return Ok(new { Direct = direct });
    }

    /// <summary>Records one durable erasure request for the owned document.</summary>
    /// <response code="202">The request was recorded.</response>
    /// <response code="404">The document is unavailable to this caller.</response>
    [HttpPost]
    public async Task<IActionResult> Submit(Guid id, CancellationToken ct)
    {
        var request = await Erasure.SubmitAsync(id, UserId, ct);
        await NotifyQueueAsync();
        return Accepted(ViewOf(request));
    }

    /// <summary>Reads the current per-copy state without exposing the case evidence or storage keys.</summary>
    /// <response code="200">The request is visible to its owner.</response>
    [HttpGet]
    public async Task<IActionResult> Read(Guid id, CancellationToken ct)
    {
        var request = await Erasure.ReadAsync(id, UserId, ct);
        Response.Headers.CacheControl = "private, no-store";
        return Ok(ViewOf(request));
    }

    /// <summary>Manually retries copies that have not been confirmed absent.</summary>
    /// <response code="200">The state after the manual pass.</response>
    [HttpPost("retry")]
    public async Task<IActionResult> Retry(Guid id, CancellationToken ct)
    {
        var request = await Erasure.RetryAsync(id, UserId, ct);
        await NotifyQueueAsync();
        return Ok(ViewOf(request));
    }

    private static object ViewOf(Request request) =>
        new
        {
            request.Id,
            request.RequestedAt,
            IsComplete = request.IsFullyComplete,
            WorkflowComplete = request.IsComplete,
            request.ExternalScopeComplete,
            request.InventoryVerified,
            ExternalCopies = request
                .ExternalReviews.LastOrDefault()
                ?.Copies.Select(copy => new
                {
                    Location = copy.Location.ToString(),
                    State = copy.State.ToString(),
                }),
            Copies = request.Copies.Select(copy => new
            {
                copy.VersionId,
                copy.NextAttempt,
                Status = copy.Status.ToString(),
            }),
        };
}
