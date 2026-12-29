using System.Net;
using Caps.Gateway.Security;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace Caps.Architecture.Tests;

public sealed class ClientPortTests
{
    [Theory]
    [InlineData("192.0.2.10", "203.0.113.2", "1", "1")]
    [InlineData("::ffff:192.0.2.10", "2001:db8::2", "65535", "65535")]
    [InlineData("192.0.2.11", "203.0.113.2", "1234", null)]
    [InlineData("127.0.0.1", "203.0.113.2", "1234", null)]
    [InlineData("192.0.2.10", "203.0.113.2, 192.0.2.3", "1234", null)]
    [InlineData("192.0.2.10", "203.0.113.2", "0", null)]
    [InlineData("192.0.2.10", "203.0.113.2", "65536", null)]
    public async Task Only_the_configured_sender_can_supply_one_pair(
        string peer,
        string ip,
        string port,
        string? expected
    )
    {
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(
                new Dictionary<string, string?> { ["Gateway:KnownProxies:0"] = "192.0.2.10" }
            )
            .Build();
        await using var services = new ServiceCollection()
            .AddGatewayForwardedHeaders(config)
            .BuildServiceProvider();
        var guard = new ClientPortMiddleware(
            _ => Task.CompletedTask,
            services.GetRequiredService<IOptions<ForwardedHeadersOptions>>()
        );
        var request = new DefaultHttpContext();
        request.Connection.RemoteIpAddress = IPAddress.Parse(peer);
        request.Request.Headers["X-Forwarded-For"] = ip;
        request.Request.Headers[ClientPortMiddleware.Header] = port;
        await guard.InvokeAsync(request);
        Assert.Equal(
            expected,
            request.Request.Headers[ClientPortMiddleware.Header].FirstOrDefault()
        );
    }
}
