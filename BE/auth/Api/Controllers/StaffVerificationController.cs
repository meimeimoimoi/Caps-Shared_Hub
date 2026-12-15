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
public sealed class StaffVerificationController(IStaffPasskeys passkeys, ICurrentUser currentUser)
    : ControllerBase
{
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
        EnsureEnabled();
        var challenge = await passkeys.BeginAsync(User, true, true, null, null, ct);
        Response.Headers.CacheControl = "private, no-store";
        return Ok(ApiResponse<StaffChallenge>.Ok(challenge));
    }

    /// <summary>Validates the browser response and returns an action proof when requested.</summary>
    [HttpPost("finish")]
    public async Task<IActionResult> Finish(StaffVerificationFinish request, CancellationToken ct)
    {
        var proof = await passkeys.FinishAsync(User, request.Challenge, request.Credential, ct);
        Response.Headers.CacheControl = "private, no-store";
        return Ok(ApiResponse<object>.Ok(new { proof }));
    }

    /// <summary>Records the first System Admin approval for staff recovery.</summary>
    [
        HttpPost("recovery/{target:guid}"),
        RequirePermission(Permission.UserManage),
        RequireStaffAction
    ]
    public async Task<IActionResult> RequestRecovery(Guid target, CancellationToken ct)
    {
        EnsureEnabled();
        var request = await passkeys.RequestRecoveryAsync(target, currentUser.RequireUserId(), ct);
        return Ok(ApiResponse<Guid>.Ok(request));
    }

    /// <summary>Records the second System Admin approval and revokes the lost credentials and sessions.</summary>
    [
        HttpPost("recovery/{target:guid}/{request:guid}"),
        RequirePermission(Permission.UserManage),
        RequireStaffAction
    ]
    public async Task<IActionResult> ApproveRecovery(
        Guid target,
        Guid request,
        CancellationToken ct
    )
    {
        EnsureEnabled();
        var code = await passkeys.ApproveRecoveryAsync(
            target,
            currentUser.RequireUserId(),
            request,
            ct
        );
        Response.Headers.CacheControl = "private, no-store";
        return Ok(ApiResponse<string>.Ok(code));
    }

    private void EnsureEnabled()
    {
        if (
            !StaffVerification.Enabled(
                HttpContext.RequestServices.GetRequiredService<IConfiguration>()
            )
        )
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
