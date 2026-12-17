using Caps.Common.Application;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Authorization.Infrastructure;

namespace Caps.Common.Security;

/// <summary>Requires at least one listed permission in the access token (403 otherwise); tokens only carry permissions once ACTIVE.</summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method, AllowMultiple = true)]
public sealed class RequirePermissionAttribute : AuthorizeAttribute, IAuthorizationRequirementData
{
    private readonly string[] _permissions;

    public RequirePermissionAttribute(Permission permission) =>
        _permissions = [permission.ToString()];

    public RequirePermissionAttribute(
        Permission first,
        Permission second,
        params Permission[] rest
    ) => _permissions = [first.ToString(), second.ToString(), .. rest.Select(p => p.ToString())];

    // Same claim name auth writes in JwtAccessTokenIssuer: "permission", singular
    public IEnumerable<IAuthorizationRequirement> GetRequirements() =>
        [new ClaimsAuthorizationRequirement("permission", _permissions)];
}
