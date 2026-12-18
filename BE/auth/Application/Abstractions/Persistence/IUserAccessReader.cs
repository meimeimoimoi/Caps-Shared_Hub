namespace Caps.Auth.Application.Abstractions.Persistence;

/// <summary>Read-only view of what a user may do (roles and the permissions they grant).</summary>
public interface IUserAccessReader
{
    Task<string[]> GetRoleCodesAsync(Guid userId, CancellationToken ct);

    Task<Guid[]> FilterActiveAccountsByRoleAsync(
        Guid[] userIds,
        string roleCode,
        CancellationToken ct
    );
}
