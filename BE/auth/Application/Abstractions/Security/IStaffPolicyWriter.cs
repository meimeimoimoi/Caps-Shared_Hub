namespace Caps.Auth.Application.Abstractions.Security;

public interface IStaffPolicyWriter
{
    Task ChangeAsync(Guid actor, bool enabled, long version, string reason, CancellationToken ct);
}
