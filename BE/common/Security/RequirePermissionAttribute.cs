using Caps.Common.Application;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Authorization.Infrastructure;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Caps.Common.Security;

/// <summary>Requires a permission in the access token (403 otherwise); tokens only carry permissions once ACTIVE.</summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method, AllowMultiple = true)]
public sealed class RequirePermissionAttribute(Permission permission)
    : AuthorizeAttribute,
        IAuthorizationRequirementData,
        IAsyncAuthorizationFilter
{
    // Same claim name auth writes in JwtAccessTokenIssuer: "permission", singular
    public IEnumerable<IAuthorizationRequirement> GetRequirements() =>
        [new ClaimsAuthorizationRequirement("permission", [permission.ToString()])];

    /// <summary>Enforces staff verification after standard permission checks.</summary>
    public async Task OnAuthorizationAsync(AuthorizationFilterContext context)
    {
        var http = context.HttpContext;
        var services = http.RequestServices;
        if (
            !StaffVerification.IsStaffPermission(permission)
            || !StaffVerification.Enabled(services.GetRequiredService<IConfiguration>())
        )
        {
            return;
        }
        if (http.Items.ContainsKey(SessionRevocationCheck.UncheckedItem))
        {
            throw CommonErrors.SessionCheckUnavailable();
        }
        var verification =
            services.GetService<StaffVerification>()
            ?? throw CommonErrors.SessionCheckUnavailable();
        if (!await verification.IsVerifiedAsync(StaffVerification.Scope(http.User)))
        {
            throw StaffVerification.Required();
        }
    }
}
