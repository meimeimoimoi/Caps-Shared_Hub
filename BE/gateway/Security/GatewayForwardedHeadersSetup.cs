using System.Net;
using Microsoft.AspNetCore.HttpOverrides;

namespace Caps.Gateway.Security;

/// <summary>Configures trusted reverse proxies so rate limits and upstream services see real client IPs.</summary>
public static class GatewayForwardedHeadersSetup
{
    /// <summary>Reads Gateway:KnownProxies and enables X-Forwarded-For / X-Forwarded-Proto processing.</summary>
    public static IServiceCollection AddGatewayForwardedHeaders(
        this IServiceCollection services,
        IConfiguration config
    )
    {
        services.Configure<ForwardedHeadersOptions>(o =>
        {
            o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
            var proxies = config.GetSection("Gateway:KnownProxies").Get<string[]>() ?? [];
            if (proxies.Length > 0)
            {
                o.KnownNetworks.Clear();
                o.KnownProxies.Clear();
            }
            foreach (var proxy in proxies)
            {
                o.KnownProxies.Add(IPAddress.Parse(proxy));
            }
        });
        return services;
    }

    /// <summary>Checks the client port against the direct sender first, then applies the forwarded headers.</summary>
    public static WebApplication UseGatewayForwardedHeaders(this WebApplication app)
    {
        app.UseMiddleware<ClientPortMiddleware>();
        app.UseForwardedHeaders();
        return app;
    }
}
