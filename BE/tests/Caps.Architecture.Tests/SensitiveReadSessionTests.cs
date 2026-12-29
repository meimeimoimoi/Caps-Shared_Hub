using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Json;
using System.Reflection;
using System.Security.Claims;
using System.Text;
using Caps.Common.Api;
using Caps.Common.Application;
using Caps.Common.Security;
using Caps.Expert.Api.Controllers;
using Caps.Notification.Data;
using Caps.Notification.Features.AuditLogs;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.IdentityModel.Tokens;

namespace Caps.Architecture.Tests;

public sealed class SensitiveReadSessionTests
{
    internal static readonly Guid Owner = Guid.Parse("d6f3a875-afda-44f2-9643-a436953a9e73");
    private static readonly SymmetricSecurityKey Key = new(
        Encoding.UTF8.GetBytes("dummy-test-signing-key-not-a-real-secret-12345678")
    );

    [Theory]
    [InlineData(Permission.AuthenticationLogRead)]
    [InlineData(Permission.AuthenticationLogInvestigate)]
    [InlineData(Permission.AuditLogRead)]
    [InlineData(Permission.SensitiveAuditRead)]
    public void Log_permissions_require_verified_staff_sessions_when_enabled(
        Permission permission
    ) => Assert.True(StaffVerification.IsStaffPermission(permission));

    [Fact]
    public void Qualification_final_decision_requires_session_check_and_mandatory_staff_verification()
    {
        var method = typeof(QualificationApprovalsController).GetMethod(
            nameof(QualificationApprovalsController.Decide)
        );
        Assert.NotNull(method);
        Assert.NotNull(method.GetCustomAttribute<RequireSessionCheckAttribute>());
        Assert.True(method.GetCustomAttribute<RequireStaffActionAttribute>()?.RequireEnabledPolicy);
    }

    [Theory]
    [InlineData("APPROVE")]
    [InlineData("RETURN_FOR_REVIEW")]
    public async Task Final_decision_is_unavailable_when_staff_verification_is_disabled(
        string decision
    )
    {
        await using var app = CreateApp("valid", includeApprovals: true);
        await app.StartAsync();
        try
        {
            using var client = new HttpClient { BaseAddress = new Uri(app.Urls.Single()) };
            var token = new JwtSecurityToken(
                claims:
                [
                    new("sub", Owner.ToString()),
                    new("token_version", "0"),
                    new("jti", "test-final-decision"),
                    new("permission", "fixture-read"),
                    new("permission", Permission.ExpertApprove.ToString()),
                ],
                expires: DateTime.UtcNow.AddMinutes(5),
                signingCredentials: new SigningCredentials(Key, SecurityAlgorithms.HmacSha256)
            );
            client.DefaultRequestHeaders.Authorization = new(
                "Bearer",
                new JwtSecurityTokenHandler().WriteToken(token)
            );

            // The same token must pass authentication and the session check before testing the staff policy.
            using var control = await client.GetAsync("/fixture/sensitive-read");
            Assert.Equal(HttpStatusCode.OK, control.StatusCode);
            using var response = await client.PostAsJsonAsync(
                $"/api/v1/admin/experts/approvals/{Guid.NewGuid()}/final-decision",
                new { decision, note = "Synthetic final review" }
            );
            Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
            Assert.Contains(
                "SESSION_CHECK_UNAVAILABLE",
                await response.Content.ReadAsStringAsync()
            );
        }
        finally
        {
            await app.StopAsync();
        }
    }

    private static WebApplication CreateApp(
        string scenario,
        bool includeApprovals = false,
        string? auditDb = null
    )
    {
        var builder = WebApplication.CreateBuilder(
            new WebApplicationOptions { EnvironmentName = "Production" }
        );
        builder.Logging.ClearProviders();
        var mvc = builder
            .Services.AddControllers()
            .AddApplicationPart(typeof(SensitiveReadFixtureController).Assembly);
        if (includeApprovals)
        {
            builder.Configuration["StaffVerification:Enabled"] = "false";
            mvc.AddApplicationPart(typeof(QualificationApprovalsController).Assembly);
        }
        if (auditDb is not null)
        {
            builder.Configuration["StaffVerification:Enabled"] = "false";
            mvc.AddApplicationPart(typeof(AuditLogsController).Assembly);
            builder.Services.AddHttpContextAccessor();
            builder.Services.AddScoped<ICurrentUser, HttpContextCurrentUser>();
            builder.Services.AddSingleton(TimeProvider.System);
            builder.Services.AddDbContext<NotificationDbContext>(options =>
                options.UseNpgsql(auditDb)
            );
        }
        builder.Services.AddProblemDetails();
        builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
        if (scenario != "missing-store")
            builder.Services.AddSingleton<ISessionRevocationStore>(new Store(scenario));
        builder.Services.AddSingleton<ReadCounter>();
        builder
            .Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
            .AddJwtBearer(options =>
            {
                options.MapInboundClaims = false;
                options.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidateIssuer = false,
                    ValidateAudience = false,
                    IssuerSigningKey = Key,
                    ValidateIssuerSigningKey = true,
                    ClockSkew = TimeSpan.Zero,
                };
                options.Events = new JwtBearerEvents
                {
                    OnTokenValidated = SessionRevocationCheck.OnTokenValidated,
                };
            });
        builder.Services.AddAuthorization(options =>
            options.AddPolicy(
                "fixture-read",
                p => p.RequireAuthenticatedUser().RequireClaim("permission", "fixture-read")
            )
        );
        var app = builder.Build();
        app.Urls.Add("http://127.0.0.1:0");
        app.UseExceptionHandler();
        app.UseAuthentication();
        app.UseAuthorization();
        app.MapControllers();
        return app;
    }

    internal static async Task CheckActivityEndpointAsync(string connection)
    {
        foreach (var scenario in new[] { "valid", "unavailable" })
        {
            await using var app = CreateApp(scenario, auditDb: connection);
            await app.StartAsync();
            try
            {
                using var client = new HttpClient { BaseAddress = new Uri(app.Urls.Single()) };
                foreach (var permission in new[] { Permission.UserManage, Permission.AuditLogRead })
                {
                    var token = new JwtSecurityToken(
                        claims:
                        [
                            new("sub", Owner.ToString()),
                            new("token_version", "0"),
                            new("jti", "fixture-audit"),
                            new("permission", permission.ToString()),
                        ],
                        expires: DateTime.UtcNow.AddMinutes(5),
                        signingCredentials: new SigningCredentials(
                            Key,
                            SecurityAlgorithms.HmacSha256
                        )
                    );
                    client.DefaultRequestHeaders.Authorization = new(
                        "Bearer",
                        new JwtSecurityTokenHandler().WriteToken(token)
                    );
                    using var response = await client.GetAsync("/api/v1/admin/audit-logs");
                    if (permission == Permission.UserManage)
                    {
                        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
                    }
                    else if (scenario == "unavailable")
                    {
                        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
                    }
                    else
                    {
                        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
                        var body = await response.Content.ReadAsStringAsync();
                        Assert.Contains("AI_ANSWER_FAILED", body);
                        Assert.DoesNotContain("SENSITIVE_REVIEW_ACCESS", body);
                        Assert.DoesNotContain("AUTHENTICATION_LOG_INVESTIGATED", body);
                        Assert.DoesNotContain("PRIVATE_MARKER", body);
                        Assert.True(response.Headers.CacheControl?.NoStore);
                    }
                }
            }
            finally
            {
                await app.StopAsync();
            }
        }
    }

    [Theory]
    [InlineData("valid", 200)]
    [InlineData("revoked", 401)]
    [InlineData("unavailable", 503)]
    [InlineData("missing-store", 503)]
    [InlineData("anonymous", 401)]
    [InlineData("expired", 401)]
    [InlineData("invalid-signature", 401)]
    [InlineData("wrong-owner", 404)]
    [InlineData("wrong-permission", 403)]
    public async Task Sensitive_reads_require_a_checkable_authorized_session(
        string scenario,
        int expected
    )
    {
        await using var app = CreateApp(scenario);
        await app.StartAsync();
        try
        {
            using var client = new HttpClient { BaseAddress = new Uri(app.Urls.Single()) };
            if (scenario != "anonymous")
            {
                var token = new JwtSecurityToken(
                    claims:
                    [
                        new("sub", (scenario == "wrong-owner" ? Guid.NewGuid() : Owner).ToString()),
                        new("token_version", "0"),
                        new("jti", "dummy-token-id"),
                        new("permission", scenario == "wrong-permission" ? "none" : "fixture-read"),
                    ],
                    expires: DateTime.UtcNow.AddMinutes(scenario == "expired" ? -1 : 5),
                    signingCredentials: new SigningCredentials(
                        scenario == "invalid-signature"
                            ? new SymmetricSecurityKey(
                                Encoding.UTF8.GetBytes(
                                    "dummy-wrong-test-signing-key-not-real-12345678"
                                )
                            )
                            : Key,
                        SecurityAlgorithms.HmacSha256
                    )
                );
                client.DefaultRequestHeaders.Authorization = new(
                    "Bearer",
                    new JwtSecurityTokenHandler().WriteToken(token)
                );
            }
            using var response = await client.GetAsync("/fixture/sensitive-read");
            Assert.Equal(expected, (int)response.StatusCode);
            var body = await response.Content.ReadAsStringAsync();
            Assert.Equal(
                expected == 200 ? 1 : 0,
                app.Services.GetRequiredService<ReadCounter>().Count
            );
            if (expected != 200)
                Assert.DoesNotContain("dummy-private-record", body);
            if (expected == 503)
                Assert.Contains("SESSION_CHECK_UNAVAILABLE", body);
            if (scenario is "unavailable" or "missing-store")
            {
                Assert.Equal(
                    HttpStatusCode.OK,
                    (await client.GetAsync("/fixture/public")).StatusCode
                );
            }
            if (scenario == "unavailable")
            {
                ((Store)app.Services.GetRequiredService<ISessionRevocationStore>()).Recovered =
                    true;
                Assert.Equal(
                    HttpStatusCode.OK,
                    (await client.GetAsync("/fixture/sensitive-read")).StatusCode
                );
                Assert.Equal(1, app.Services.GetRequiredService<ReadCounter>().Count);
            }
        }
        finally
        {
            await app.StopAsync();
        }
    }

    [Fact]
    public void Sensitive_controller_reads_carry_session_checks()
    {
        Type[] controllers =
        [
            typeof(Caps.Expert.Api.Controllers.ApplicationsController),
            typeof(Caps.Expert.Api.Controllers.QualificationsController),
            typeof(Caps.Expert.Api.Controllers.ApplicationReviewsController),
            typeof(Caps.Expert.Api.Controllers.QualificationReviewsController),
            typeof(Caps.Expert.Api.Controllers.QualificationApprovalsController),
            typeof(Caps.Expert.Api.Controllers.MyViolationsController),
            typeof(Caps.Expert.Api.Controllers.AdminExpertViolationsController),
            typeof(Caps.Expert.Api.Controllers.AdminExcuseRequestsController),
            typeof(Caps.Expert.Api.Controllers.AdminManagedExpertsController),
            typeof(Caps.Workflow.Api.Controllers.DocumentController),
            typeof(Caps.Workflow.Api.Controllers.ReviewCasesController),
            typeof(Caps.Workflow.Api.Controllers.ReviewCaseAttachmentsController),
            typeof(Caps.Workflow.Api.Controllers.AdminDisputesController),
            typeof(Caps.Workflow.Api.Controllers.ReviewCaseMessagesController),
            typeof(Caps.Workflow.Api.Controllers.AdminReviewCaseMessagesController),
            typeof(Caps.Workflow.Api.Controllers.AdminReviewCasesController),
            typeof(Caps.Workflow.Api.Controllers.ChatController),
        ];
        foreach (var controller in controllers)
        {
            foreach (
                var action in controller.GetMethods(
                    BindingFlags.Instance | BindingFlags.Public | BindingFlags.DeclaredOnly
                )
            )
            {
                var get = action.GetCustomAttribute<HttpGetAttribute>();
                var download =
                    action.GetCustomAttribute<HttpPostAttribute>()?.Template?.EndsWith("/download")
                    == true;
                if ((get == null && !download) || get?.Template == "terms")
                    continue;
                Assert.True(
                    action.IsDefined(typeof(RequireSessionCheckAttribute)),
                    $"Missing session check: {controller.Name}.{action.Name}"
                );
            }
        }
    }

    private sealed class Store(string scenario) : ISessionRevocationStore
    {
        public bool Recovered { get; set; }

        public Task<bool?> IsRevokedAsync(
            Guid userId,
            int tokenVersion,
            string? tokenId,
            CancellationToken ct
        ) =>
            Task.FromResult<bool?>(
                Recovered ? false
                : scenario == "revoked" ? true
                : scenario == "unavailable" ? null
                : false
            );

        public Task RevokeAllAsync(Guid userId, int tokenVersion, CancellationToken ct) =>
            Task.CompletedTask;

        public Task RevokeTokenAsync(
            string tokenId,
            DateTimeOffset expiresAt,
            CancellationToken ct
        ) => Task.CompletedTask;
    }
}

public sealed class ReadCounter
{
    public int Count { get; set; }
}

[ApiController, Route("fixture"), Authorize(Policy = "fixture-read")]
public sealed class SensitiveReadFixtureController(ReadCounter counter) : ControllerBase
{
    [HttpGet("sensitive-read"), RequireSessionCheck]
    public IActionResult Read()
    {
        if (User.FindFirstValue("sub") != SensitiveReadSessionTests.Owner.ToString())
            return NotFound();
        counter.Count++;
        return Ok("dummy-private-record");
    }

    [HttpGet("public"), AllowAnonymous]
    public IActionResult Public() => Ok();
}
