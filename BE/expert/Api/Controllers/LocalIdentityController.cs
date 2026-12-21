using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Expert.Api.Controllers;

/// <summary>Isolated development-only intake of synthetic identity previews. Never passes evidence to AI.</summary>
[ApiController, Authorize(Policy = "AuthSession"), RequireSessionCheck]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
[Route("api/v1/experts/me/application/{application:guid}/identity/{kind}")]
public sealed class LocalIdentityController(
    ICurrentUser currentUser,
    IEnumerable<ILocalIdentityVault> vaults
) : ControllerBase
{
    private const string ReviewRoute =
        "~/api/v1/admin/experts/applications/{application:guid}/identity/{kind}";
    private ILocalIdentityVault Vault => vaults.SingleOrDefault() ?? throw CommonErrors.NotFound();
    private Guid UserId => currentUser.RequireUserId();

    /// <summary>Stores a scanned PNG preview without accepting a file name or original metadata.</summary>
    [HttpPut, RequestSizeLimit(5242880), Consumes("image/png")]
    public async Task<IActionResult> Upload(Guid application, string kind, CancellationToken ct)
    {
        var vault = Vault;
        Applicant.From(currentUser).EnsureVerified();
        await using var buffer = new MemoryStream();
        await Request.Body.CopyToAsync(buffer, ct);
        var version = await vault.UploadAsync(application, UserId, kind, buffer.ToArray(), ct);
        return Ok(new { Data = new { Version = version } });
    }

    /// <summary>Previews a draft image only while the applicant still owns an unsubmitted application.</summary>
    [HttpGet]
    public async Task<IActionResult> Preview(Guid application, string kind, CancellationToken ct)
    {
        var view = await Vault.PreviewAsync(application, UserId, kind, false, ct);
        return await RenderAsync(view, ct);
    }

    /// <summary>Withdraws an unsubmitted preview and records destruction.</summary>
    [HttpDelete]
    public async Task<IActionResult> Withdraw(Guid application, string kind, CancellationToken ct)
    {
        await Vault.WithdrawAsync(application, UserId, kind, ct);
        return NoContent();
    }

    /// <summary>Verifies the current review claim and staff proof before every preview.</summary>
    [
        HttpPost(ReviewRoute + "/preview"),
        RequirePermission(Permission.ExpertReview),
        RequireStaffAction(RequireEnabledPolicy = true)
    ]
    public async Task<IActionResult> Review(Guid application, string kind, CancellationToken ct)
    {
        var view = await Vault.PreviewAsync(application, UserId, kind, true, ct);
        return await RenderAsync(view, ct);
    }

    private async Task<IActionResult> RenderAsync(
        (Stream Image, Guid Version, int IdleMinutes) view,
        CancellationToken ct
    )
    {
        await using var image = view.Image;
        await using var buffer = new MemoryStream();
        await image.CopyToAsync(buffer, ct);
        return Ok(
            new
            {
                Data = new
                {
                    view.Version,
                    view.IdleMinutes,
                    Image = buffer.ToArray(),
                },
            }
        );
    }

    /// <summary>Confirms the exact version viewed before removing it from the vault.</summary>
    [
        HttpPost(ReviewRoute + "/{version:guid}/verify"),
        RequirePermission(Permission.ExpertReview),
        RequireStaffAction(RequireEnabledPolicy = true)
    ]
    public async Task<IActionResult> Verify(
        Guid application,
        string kind,
        Guid version,
        CancellationToken ct
    )
    {
        await Vault.VerifyAsync(application, UserId, kind, version, ct);
        return NoContent();
    }

    /// <summary>Lists outstanding deadlines for synthetic identity documents.</summary>
    /// <remarks>Includes only the decision anchor, version and status. An image requires a separate review claim.</remarks>
    /// <response code="200">Current review items without image data.</response>
    /// <response code="403">The caller is not an approver.</response>
    [
        HttpGet("~/api/v1/admin/experts/identity/response-windows"),
        RequirePermission(Permission.ExpertApprove)
    ]
    public async Task<IActionResult> ResponseWindows(CancellationToken ct)
    {
        var items = await Vault.ReviewQueueAsync(UserId, ct);
        return Ok(new { Data = items });
    }

    public sealed record ResponseWindow(DateTimeOffset DecisionAt, DateTimeOffset End);

    /// <summary>Records the authoritative response deadline for one decision and identity version.</summary>
    /// <remarks>Requires an independent approver and a fresh staff proof.</remarks>
    /// <response code="204">The current window was recorded.</response>
    /// <response code="403">The decision, role or version did not match.</response>
    [
        HttpPost(ReviewRoute + "/{version:guid}/response-window"),
        RequirePermission(Permission.ExpertApprove),
        RequireStaffAction(RequireEnabledPolicy = true)
    ]
    public async Task<IActionResult> RecordResponse(
        Guid application,
        string kind,
        Guid version,
        [FromBody] ResponseWindow window,
        CancellationToken ct
    )
    {
        await Vault.RecordResponseAsync(
            application,
            UserId,
            kind,
            version,
            window.DecisionAt,
            window.End,
            ct
        );
        return NoContent();
    }

    /// <summary>Attaches a version-specific hold to an assigned review.</summary>
    [
        HttpPost(ReviewRoute + "/{version:guid}/holds/{dispute:guid}"),
        RequirePermission(Permission.ExpertReview),
        RequireStaffAction(RequireEnabledPolicy = true)
    ]
    public async Task<IActionResult> Hold(
        Guid application,
        string kind,
        Guid version,
        Guid dispute,
        CancellationToken ct
    )
    {
        await Vault.HoldAsync(application, UserId, kind, version, dispute, false, ct);
        return NoContent();
    }

    /// <summary>Releases one hold only after independent staff verification.</summary>
    [
        HttpDelete(ReviewRoute + "/{version:guid}/holds/{dispute:guid}"),
        RequirePermission(Permission.ExpertApprove),
        RequireStaffAction(RequireEnabledPolicy = true)
    ]
    public async Task<IActionResult> Release(
        Guid application,
        string kind,
        Guid version,
        Guid dispute,
        CancellationToken ct
    )
    {
        await Vault.HoldAsync(application, UserId, kind, version, dispute, true, ct);
        return NoContent();
    }
}
