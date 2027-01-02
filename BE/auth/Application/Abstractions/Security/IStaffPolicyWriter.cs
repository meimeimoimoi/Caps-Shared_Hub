namespace Caps.Auth.Application.Abstractions.Security;

/// <summary>
/// Turns the staff verification policy on or off, recording who changed it and why; a stale version is a
/// conflict.
/// </summary>
public interface IStaffPolicyWriter
{
    Task ChangeAsync(Guid actor, bool enabled, long version, string reason, CancellationToken ct);
}
