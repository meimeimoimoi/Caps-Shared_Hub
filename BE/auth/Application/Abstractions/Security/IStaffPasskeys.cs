using System.Security.Claims;
using System.Text.Json;
using Caps.Auth.Application.DTOs.Responses;

namespace Caps.Auth.Application.Abstractions.Security;

/// <summary>Options from a browser-bound WebAuthn challenge.</summary>
public sealed record StaffChallenge(string Id, JsonElement Options);

/// <summary>Returns an action proof or a replacement session after staff verification.</summary>
public sealed record StaffCompletion(string? Proof = null, SessionResult? Replacement = null);

/// <summary>Identifies a staff account and its current passkey recovery request status.</summary>
public sealed record RecoveryCandidate(
    Guid Id,
    string Name,
    string Email,
    Guid RequestId,
    string Role,
    string Reason,
    DateTimeOffset RequestedAt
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
    Task<StaffCompletion> FinishAsync(
        ClaimsPrincipal actor,
        string challenge,
        JsonElement response,
        CancellationToken ct
    );
    Task<string> MyRecoveryAsync(ClaimsPrincipal actor, CancellationToken ct);
    Task<string> SubmitRecoveryAsync(ClaimsPrincipal actor, string reason, CancellationToken ct);
    Task<Guid> ReviewRecoveryAsync(Guid requestId, Guid actor, bool approve, CancellationToken ct);
    Task<string> IssueBackupAsync(Guid actor, CancellationToken ct);
}
