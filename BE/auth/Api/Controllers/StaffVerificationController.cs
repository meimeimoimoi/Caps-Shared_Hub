using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using Caps.Auth.Application.Abstractions.Security;
using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Caps.Auth.Api.Controllers;

/// <summary>Passkey verification for an authenticated staff session.</summary>
[ApiController, Route("api/v1/auth/staff-verification")]
[Authorize(Policy = "ActiveAccount"), RequireSessionCheck]
public sealed class StaffVerificationController(
    IStaffPasskeys passkeys,
    ICurrentUser currentUser,
    RefreshCookie refreshCookie
) : ControllerBase
{
    /// <summary>Reports the current staff account's device setup and session state.</summary>
    [HttpGet("state")]
    public async Task<IActionResult> State(CancellationToken ct)
    {
        Response.Headers.CacheControl = "private, no-store";
        var policy = await StaffPolicy.ReadAsync(HttpContext);
        var state =
            policy.Enabled ? await passkeys.GetStateAsync(User, ct)
            : policy.Version == 0 ? "UNCONFIGURED"
            : "DISABLED";
        return Ok(ApiResponse<string>.Ok(state));
    }

    /// <summary>Emails a setup or recovery code to the authenticated staff member.</summary>
    /// <remarks>Repeated automatic requests reuse an unexpired code.</remarks>
    /// <response code="204">A code was queued or is already available.</response>
    [HttpPost("activation")]
    public async Task<IActionResult> Activate(CancellationToken ct, [FromQuery] bool resend = false)
    {
        await passkeys.SendActivationAsync(User, resend, ct);
        return NoContent();
    }

    /// <summary>Starts a registration or assertion ceremony for the signed-in staff account.</summary>
    [HttpPost("begin")]
    public async Task<IActionResult> Begin(StaffVerificationStart request, CancellationToken ct)
    {
        var challenge = await passkeys.BeginAsync(
            User,
            request.Enroll,
            false,
            request.Bootstrap,
            request.Fingerprint,
            ct
        );
        Response.Headers.CacheControl = "private, no-store";
        return Ok(ApiResponse<StaffChallenge>.Ok(challenge));
    }

    /// <summary>Starts an additional enrollment after a fresh proof from an existing passkey.</summary>
    [HttpPost("add-device"), RequireStaffAction]
    public async Task<IActionResult> AddDevice(CancellationToken ct)
    {
        await EnsureEnabledAsync();
        var challenge = await passkeys.BeginAsync(User, true, true, null, null, ct);
        Response.Headers.CacheControl = "private, no-store";
        return Ok(ApiResponse<StaffChallenge>.Ok(challenge));
    }

    /// <summary>Validates the browser response and returns an action proof when requested.</summary>
    [HttpPost("finish")]
    public async Task<IActionResult> Finish(StaffVerificationFinish request, CancellationToken ct)
    {
        var completion = await passkeys.FinishAsync(
            User,
            request.Challenge,
            request.Credential,
            ct
        );
        Response.Headers.CacheControl = "private, no-store";
        var session = completion.Replacement is { } replacement
            ? refreshCookie.Issue(Response, replacement).Data
            : null;
        return Ok(ApiResponse<object>.Ok(new { proof = completion.Proof, session }));
    }

    public sealed record RecoveryReason(
        [Required, RegularExpression("^(LOST|REPLACED|UNAVAILABLE)$")] string Reason
    );

    /// <summary>Reads the signed-in staff member's own recovery status.</summary>
    /// <response code="200">Current status.</response>
    [HttpGet("my-recovery")]
    public async Task<IActionResult> MyRecovery(CancellationToken ct)
    {
        await EnsureEnabledAsync();
        Response.Headers.CacheControl = "private, no-store";
        var state = await passkeys.MyRecoveryAsync(User, ct);
        return Ok(ApiResponse<string>.Ok(state));
    }

    /// <summary>Requests recovery without granting access or revoking any keys.</summary>
    /// <response code="200">Request pending.</response>
    [HttpPost("my-recovery")]
    public async Task<IActionResult> SubmitRecovery(
        [FromBody] RecoveryReason body,
        CancellationToken ct
    )
    {
        await EnsureEnabledAsync();
        var state = await passkeys.SubmitRecoveryAsync(User, body.Reason, ct);
        return Ok(ApiResponse<string>.Ok(state));
    }

    /// <summary>Lists pending staff requests, oldest first.</summary>
    /// <response code="200">Pending requests.</response>
    [HttpGet("recovery"), RequirePermission(Permission.UserManage)]
    public async Task<IActionResult> RecoveryCandidates(
        CancellationToken ct,
        [FromQuery, MaxLength(254)] string? search = null
    )
    {
        await EnsureEnabledAsync();
        Response.Headers.CacheControl = "private, no-store";
        var matches = await passkeys.SearchRecoveryAsync(currentUser.RequireUserId(), search, ct);
        return Ok(ApiResponse<RecoveryCandidate[]>.Ok(matches));
    }

    /// <summary>Authorizes staff recovery with an email OTP for the target.</summary>
    [
        HttpPost("recovery/{requestId:guid}/{decision:regex(^(approve|reject)$)}"),
        RequirePermission(Permission.UserManage),
        RequireStaffAction
    ]
    public async Task<IActionResult> ReviewRecovery(
        Guid requestId,
        string decision,
        CancellationToken ct
    )
    {
        await EnsureEnabledAsync();
        var request = await passkeys.ReviewRecoveryAsync(
            requestId,
            currentUser.RequireUserId(),
            decision.Equals("approve", StringComparison.OrdinalIgnoreCase),
            ct
        );
        return Ok(ApiResponse<Guid>.Ok(request));
    }

    /// <summary>Rotates the single administrator backup code after a fresh passkey proof.</summary>
    /// <remarks>Only the hash is retained. Registering a replacement also requires an email OTP.</remarks>
    /// <response code="200">The new single-use code, displayed once.</response>
    [HttpPost("backup"), RequirePermission(Permission.UserManage), RequireStaffAction]
    public async Task<IActionResult> Backup(CancellationToken ct)
    {
        await EnsureEnabledAsync();
        var code = await passkeys.IssueBackupAsync(currentUser.RequireUserId(), ct);
        Response.Headers.CacheControl = "private, no-store";
        return Ok(ApiResponse<string>.Ok(code));
    }

    private async Task EnsureEnabledAsync()
    {
        if (!(await StaffPolicy.ReadAsync(HttpContext)).Enabled)
        {
            throw StaffVerification.Required();
        }
    }
}

/// <summary>Inputs for choosing a staff WebAuthn ceremony.</summary>
public sealed record StaffVerificationStart(
    bool Enroll,
    [MaxLength(256)] string? Bootstrap,
    [MaxLength(64)] string? Fingerprint
);

/// <summary>The client response to one server-issued ceremony.</summary>
public sealed record StaffVerificationFinish(
    [Required, MaxLength(64)] string Challenge,
    JsonElement Credential
);
