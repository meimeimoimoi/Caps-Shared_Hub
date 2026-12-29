using System.Security.Claims;
using System.Text.Json;

namespace Caps.Auth.Application.Abstractions.Security;

/// <summary>Options from a browser-bound WebAuthn challenge.</summary>
public sealed record StaffChallenge(string Id, JsonElement Options);

/// <summary>Identifies a staff account and its current passkey recovery request status.</summary>
public sealed record RecoveryCandidate(
    Guid Id,
    string Name,
    string Email,
    Guid? RequestId,
    bool Waiting
);

/// <summary>Staff credential enrollment, sign-in, action approval and recovery.</summary>
public interface IStaffPasskeys
{
    Task<string> GetStateAsync(ClaimsPrincipal actor, CancellationToken ct);
    Task<RecoveryCandidate[]> SearchRecoveryAsync(Guid actor, string? search, CancellationToken ct);
    Task SendActivationAsync(ClaimsPrincipal actor, bool resend, CancellationToken ct);
    Task<StaffChallenge> BeginAsync(
        ClaimsPrincipal actor,
        bool enroll,
        bool addDevice,
        string? bootstrap,
        string? fingerprint,
        CancellationToken ct
    );
    Task<string?> FinishAsync(
        ClaimsPrincipal actor,
        string challenge,
        JsonElement response,
        CancellationToken ct
    );
    Task<Guid> RequestRecoveryAsync(Guid target, Guid actor, CancellationToken ct);
    Task<string> ApproveRecoveryAsync(Guid target, Guid actor, Guid request, CancellationToken ct);
}
