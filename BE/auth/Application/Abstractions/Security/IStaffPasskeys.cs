using System.Security.Claims;
using System.Text.Json;

namespace Caps.Auth.Application.Abstractions.Security;

/// <summary>Options from a browser-bound WebAuthn challenge.</summary>
public sealed record StaffChallenge(string Id, JsonElement Options);

/// <summary>Staff credential enrollment, sign-in, action approval and recovery.</summary>
public interface IStaffPasskeys
{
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
