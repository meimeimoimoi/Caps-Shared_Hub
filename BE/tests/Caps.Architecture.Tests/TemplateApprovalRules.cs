using System.Reflection;
using Caps.Auth.Application.Common;
using Caps.Auth.Domain.Users;
using Caps.Common.Security;
using Caps.Workflow.Api.Controllers;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;

namespace Caps.Architecture.Tests;

public sealed class TemplateApprovalRules
{
    [Fact]
    public void Maker_and_checker_have_separate_permissions_and_no_legacy_publish_route()
    {
        var maker = PermissionMatrix.For([RoleCodes.KnowledgeAdmin]);
        var checker = PermissionMatrix.For([RoleCodes.SystemAdmin]);
        Assert.Contains("KnowledgeManage", maker);
        Assert.DoesNotContain("TemplateApprove", maker);
        Assert.Contains("TemplateApprove", checker);
        Assert.Contains("PricingManage", checker);
        Assert.DoesNotContain("KnowledgeManage", checker);

        var management = typeof(AdminTemplatesController);
        var approvals = typeof(AdminReviewChecklistsController);
        AssertPermission(management, "KnowledgeManage");
        AssertPermission(approvals, "TemplateApprove");
        Assert.Equal(
            "api/v1/admin/templates/approvals",
            approvals.GetCustomAttribute<RouteAttribute>()!.Template
        );
        Assert.Equal(["{id:guid}/decision"], Writes(approvals));
        Assert.Equal(
            [
                "",
                "{id:guid}/activate",
                "{id:guid}/deactivate",
                "{id:guid}/file",
                "{id:guid}/submit",
            ],
            Writes(management)
        );
        Assert.Empty(Writes(typeof(ReviewChecklistsController)));
    }

    private static string[] Writes(Type controller) =>
        controller
            .GetMethods()
            .SelectMany(m => m.GetCustomAttributes<HttpMethodAttribute>())
            .Where(a => !a.HttpMethods.Contains("GET"))
            .Select(a => a.Template ?? "")
            .Order(StringComparer.Ordinal)
            .ToArray();

    private static void AssertPermission(Type controller, string expected)
    {
        var attribute = controller.GetCustomAttribute<RequirePermissionAttribute>();
        Assert.NotNull(attribute);
        var requirement =
            Assert.IsType<Microsoft.AspNetCore.Authorization.Infrastructure.ClaimsAuthorizationRequirement>(
                Assert.Single(attribute.GetRequirements())
            );
        Assert.Equal(expected, Assert.Single(requirement.AllowedValues!));
    }
}
