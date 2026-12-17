using System.Security.Claims;
using Caps.Auth.Application.Common;
using Caps.Auth.Domain.Users;
using Caps.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Authorization.Infrastructure;
using Permission = Caps.Common.Application.Permission;

namespace Caps.Auth.UnitTests;

public sealed class PermissionMatrixTests
{
    [Fact]
    public void System_admin_has_dispute_resolve_and_never_knowledge_manage()
    {
        var permissions = PermissionMatrix.For([RoleCodes.SystemAdmin]);

        Assert.Contains(nameof(Permission.DisputeResolve), permissions);
        Assert.DoesNotContain(nameof(Permission.KnowledgeManage), permissions);
    }

    [Fact]
    public void Knowledge_admin_only_has_knowledge_manage()
    {
        var permissions = PermissionMatrix.For([RoleCodes.KnowledgeAdmin]);

        Assert.Equal([nameof(Permission.KnowledgeManage)], permissions);
    }

    [Theory]
    [InlineData(nameof(Permission.DisputeResolve), true)]
    [InlineData(nameof(Permission.KnowledgeManage), true)]
    [InlineData(nameof(Permission.UserManage), false)]
    [InlineData(null, false)]
    public async Task Require_permission_allows_any_listed_permission(
        string? heldPermission,
        bool expectedAllowed
    )
    {
        var attribute = new RequirePermissionAttribute(
            Permission.DisputeResolve,
            Permission.KnowledgeManage
        );
        var requirement = Assert.IsType<ClaimsAuthorizationRequirement>(
            Assert.Single(attribute.GetRequirements())
        );

        var claims = heldPermission is null
            ? Array.Empty<Claim>()
            : [new Claim("permission", heldPermission)];
        var principal = new ClaimsPrincipal(new ClaimsIdentity(claims, "Bearer"));
        var context = new AuthorizationHandlerContext([requirement], principal, resource: null);

        await requirement.HandleAsync(context);

        Assert.Equal(expectedAllowed, context.HasSucceeded);
    }

    [Theory]
    [InlineData(nameof(Permission.KnowledgeManage), true)]
    [InlineData(nameof(Permission.DisputeResolve), false)]
    public async Task Require_permission_single_constructor_keeps_exact_check(
        string heldPermission,
        bool expectedAllowed
    )
    {
        var attribute = new RequirePermissionAttribute(Permission.KnowledgeManage);
        var requirement = Assert.IsType<ClaimsAuthorizationRequirement>(
            Assert.Single(attribute.GetRequirements())
        );
        var principal = new ClaimsPrincipal(
            new ClaimsIdentity([new Claim("permission", heldPermission)], "Bearer")
        );
        var context = new AuthorizationHandlerContext([requirement], principal, resource: null);

        await requirement.HandleAsync(context);

        Assert.Equal(expectedAllowed, context.HasSucceeded);
    }
}
