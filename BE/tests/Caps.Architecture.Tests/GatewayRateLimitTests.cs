using System.Net;
using System.Text.Encodings.Web;
using System.Threading.RateLimiting;
using Caps.Common.Api;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Caps.Architecture.Tests;

public sealed class GatewayRateLimitTests
{
    [Fact]
    public async Task Authorization_rejections_still_consume_the_route_rate_limit()
    {
        var builder = WebApplication.CreateBuilder(
            new WebApplicationOptions { EnvironmentName = "Production" }
        );
        builder.Services.AddControllers();
        builder.Services.AddProblemDetails();
        builder.Services.AddHealthChecks();
        builder.Services.AddCors(o => o.AddPolicy("spa", p => p.AllowAnyOrigin()));
        builder
            .Services.AddAuthentication("test")
            .AddScheme<AuthenticationSchemeOptions, AnonymousHandler>("test", _ => { });
        builder.Services.AddAuthorization();
        builder.Services.AddRateLimiter(o =>
        {
            o.RejectionStatusCode = 429;
            o.AddPolicy(
                "test",
                _ =>
                    RateLimitPartition.GetFixedWindowLimiter(
                        "client",
                        _ => new FixedWindowRateLimiterOptions
                        {
                            PermitLimit = 1,
                            Window = TimeSpan.FromMinutes(1),
                            QueueLimit = 0,
                        }
                    )
            );
        });
        await using var app = builder.Build();
        app.Urls.Add("http://127.0.0.1:0");
        app.UseRouting();
        app.UseCommonApi(pipeline => pipeline.UseRateLimiter());
        app.MapGet("/protected", () => Results.Ok())
            .RequireAuthorization()
            .RequireRateLimiting("test");
        await app.StartAsync();
        try
        {
            using var client = new HttpClient { BaseAddress = new Uri(app.Urls.Single()) };
            Assert.Equal(
                HttpStatusCode.Unauthorized,
                (await client.GetAsync("/protected")).StatusCode
            );
            Assert.Equal(
                HttpStatusCode.TooManyRequests,
                (await client.GetAsync("/protected")).StatusCode
            );
        }
        finally
        {
            await app.StopAsync();
        }
    }

    private sealed class AnonymousHandler(
        IOptionsMonitor<AuthenticationSchemeOptions> options,
        ILoggerFactory logger,
        UrlEncoder encoder
    ) : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
    {
        protected override Task<AuthenticateResult> HandleAuthenticateAsync() =>
            Task.FromResult(AuthenticateResult.NoResult());
    }
}
