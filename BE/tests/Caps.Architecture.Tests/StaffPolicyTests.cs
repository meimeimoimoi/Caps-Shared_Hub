using System.Reflection;
using Caps.Auth.Api.Controllers;
using Caps.Auth.Infrastructure.Persistence;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Common.Security;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Caps.Architecture.Tests;

public sealed class StaffPolicyTests
{
    [Fact]
    public void The_auth_migration_generates_the_policy_history_table()
    {
        using var db = new AuthDbContext(
            new DbContextOptionsBuilder<AuthDbContext>()
                .UseNpgsql("Host=localhost;Database=script_only")
                .Options
        );
        var sql = db.GetService<IMigrator>()
            .GenerateScript(
                "20261230101704_LegalRevisionNumbers",
                "20261231170000_StaffPolicyHistory"
            );
        Assert.Contains("CREATE TABLE identity.staff_policy_history", sql);
    }

    private sealed class Reply(string json) : HttpMessageHandler
    {
        public int Calls { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken ct
        )
        {
            Assert.Equal(
                "https://auth.test/internal/staff-policy",
                request.RequestUri!.AbsoluteUri
            );
            Calls++;
            return Task.FromResult(
                new HttpResponseMessage(System.Net.HttpStatusCode.OK)
                {
                    Content = new StringContent(
                        json,
                        System.Text.Encoding.UTF8,
                        "application/json"
                    ),
                }
            );
        }
    }

    [Theory]
    [InlineData("{}", false)]
    [InlineData("{\"enabled\":false}", false)]
    [InlineData("{\"enabled\":false,\"version\":-1}", false)]
    [InlineData("{\"enabled\":false,\"version\":5}", true)]
    public async Task Downstream_filters_require_a_complete_policy(string json, bool valid)
    {
        var config = new ConfigurationManager
        {
            ["Jwt:JwksUrl"] = "https://auth.test/.well-known/jwks.json",
        };
        var services = new ServiceCollection();
        services.AddSingleton<IConfiguration>(config);
        services.AddCapsSessionRevocation(config);
        var reply = new Reply(json);
        services.AddHttpClient("RemoteStaffPolicy").ConfigurePrimaryHttpMessageHandler(() => reply);
        await using var provider = services.BuildServiceProvider();
        using var scope = provider.CreateScope();
        var policy = scope.ServiceProvider.GetRequiredService<IStaffPolicy>();
        if (valid)
        {
            Assert.Equal(new StaffPolicy(false, 5), await policy.ReadAsync(default));
            Assert.Equal(new StaffPolicy(false, 5), await policy.ReadAsync(default));
        }
        else
        {
            await Assert.ThrowsAsync<AppException>(() => policy.ReadAsync(default));
        }
        Assert.Equal(1, reply.Calls);
    }

    private sealed class Source(StaffPolicy policy) : IStaffPolicy
    {
        public Task<StaffPolicy> ReadAsync(CancellationToken ct) => Task.FromResult(policy);
    }

    [Theory]
    [InlineData(false, 1, true, false, true)]
    [InlineData(false, 2, false, false, true)]
    [InlineData(false, 0, true, false, false)]
    [InlineData(false, 1, true, true, false)]
    [InlineData(true, 2, false, false, false)]
    [InlineData(true, 2, true, false, false)]
    public async Task Staff_action_only_skips_proof_when_allowed(
        bool enabled,
        long version,
        bool mandatory,
        bool uncheckedSession,
        bool allowed
    )
    {
        await using var services = new ServiceCollection()
            .AddSingleton<IStaffPolicy>(new Source(new(enabled, version)))
            .BuildServiceProvider();
        var http = new DefaultHttpContext { RequestServices = services };
        if (uncheckedSession)
            http.Items["caps:session-unchecked"] = true;
        var context = new AuthorizationFilterContext(
            new ActionContext(http, new RouteData(), new ActionDescriptor()),
            []
        );
        var filter = new RequireStaffActionAttribute { RequireEnabledPolicy = mandatory };
        if (allowed)
        {
            await filter.OnAuthorizationAsync(context);
        }
        else
        {
            var error = await Assert.ThrowsAsync<AppException>(() =>
                filter.OnAuthorizationAsync(context)
            );
            Assert.Equal(CommonErrors.Codes.SessionCheckUnavailable, error.Code);
        }
    }

    [Fact]
    public void Reenabling_does_not_reuse_old_session_verification()
    {
        Assert.NotEqual(
            new StaffPolicy(true, 1).Bind("session"),
            new StaffPolicy(true, 3).Bind("session")
        );
    }

    [Fact]
    public void Changing_the_policy_requires_admin_session_and_action_filters()
    {
        var method = typeof(StaffPolicyController).GetMethod(nameof(StaffPolicyController.Change))!;
        Assert.NotNull(method.GetCustomAttribute<RequireSessionCheckAttribute>());
        Assert.NotNull(method.GetCustomAttribute<RequireStaffActionAttribute>());
        var permission = method.GetCustomAttribute<RequirePermissionAttribute>()!;
        var claim = Assert.Single(
            permission
                .GetRequirements()
                .OfType<Microsoft.AspNetCore.Authorization.Infrastructure.ClaimsAuthorizationRequirement>()
        );
        Assert.Equal(Permission.UserManage.ToString(), Assert.Single(claim.AllowedValues!));
    }
}
