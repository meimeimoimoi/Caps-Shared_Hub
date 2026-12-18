using System.ComponentModel.DataAnnotations;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Workflow.Api.DTOs.Requests;
using Caps.Workflow.Application.Abstractions.Documents;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Workflow.Api.Controllers;

/// <summary>Records and reviews holds on the source version of an assigned dispute.</summary>
[ApiController, Route("api/v1/admin/review-cases/{caseId:guid}/erasure-holds/{holdId:guid}")]
[RequireSessionCheck]
public sealed class DisputeErasureHoldsController(
    ICurrentUser currentUser,
    IEnumerable<IBusinessErasure> services
) : ControllerBase
{
    private Guid UserId => currentUser.RequireUserId();
    private IBusinessErasure Erasure => services.SingleOrDefault() ?? throw CommonErrors.NotFound();

    /// <summary>Lists pending approvals, escalations and reviews due for a delegated reviewer.</summary>
    /// <response code="200">The reviewer's work list in priority order.</response>
    [
        HttpGet("~/api/v1/admin/review-cases/erasure-holds/work"),
        RequirePermission(Permission.ExpertReview)
    ]
    public async Task<IActionResult> ListWork(CancellationToken ct)
    {
        var work = await Erasure.ListHoldWorkAsync(UserId, ct);
        Response.Headers.CacheControl = "private, no-store";
        return Ok(
            work.Select(item => new
            {
                item.CaseId,
                item.HoldId,
                item.VersionId,
                Kind = item.Kind.ToString(),
                item.ReviewAt,
            })
        );
    }

    /// <summary>The assigned staff member requests a normal or emergency hold.</summary>
    /// <response code="204">The hold proposal was recorded.</response>
    [HttpPost, RequirePermission(Permission.DisputeResolve)]
    public async Task<IActionResult> Propose(
        Guid caseId,
        Guid holdId,
        HoldRequest input,
        CancellationToken ct
    )
    {
        await Erasure.ProposeAsync(caseId, holdId, UserId, input.Emergency, input.Reason, ct);
        return NoContent();
    }

    /// <summary>An independently delegated reviewer approves a hold.</summary>
    /// <response code="204">The hold approval was recorded.</response>
    [
        HttpPost("approve"),
        RequirePermission(Permission.ExpertReview),
        RequireStaffAction(RequireEnabledPolicy = true)
    ]
    public async Task<IActionResult> Approve(Guid caseId, Guid holdId, CancellationToken ct)
    {
        await Erasure.DecideAsync(caseId, holdId, UserId, release: false, ct);
        return NoContent();
    }

    /// <summary>An independently delegated reviewer releases a hold.</summary>
    /// <response code="204">The hold release was recorded for later reassessment.</response>
    [
        HttpPost("release"),
        RequirePermission(Permission.ExpertReview),
        RequireStaffAction(RequireEnabledPolicy = true)
    ]
    public async Task<IActionResult> Release(Guid caseId, Guid holdId, CancellationToken ct)
    {
        await Erasure.DecideAsync(caseId, holdId, UserId, release: true, ct);
        return NoContent();
    }

    /// <summary>Records the independent reviewer's decision to continue the hold for another 30 days.</summary>
    /// <response code="204">The review was recorded.</response>
    [
        HttpPost("review"),
        RequirePermission(Permission.ExpertReview),
        RequireStaffAction(RequireEnabledPolicy = true)
    ]
    public async Task<IActionResult> Review(
        Guid caseId,
        Guid holdId,
        ErasureHoldReviewRequest input,
        CancellationToken ct
    )
    {
        await Erasure.RenewAsync(caseId, holdId, UserId, input.Reason, ct);
        return NoContent();
    }

    /// <summary>Indicates whether the hold should take effect pending review.</summary>
    public sealed record HoldRequest(bool Emergency, [StringLength(500)] string? Reason = null);
}
