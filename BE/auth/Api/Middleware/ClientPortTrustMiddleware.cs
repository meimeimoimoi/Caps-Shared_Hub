using System.Net;
using Microsoft.Extensions.Options;

namespace Caps.Auth.Api.Middleware;

/// <summary>
/// Auth takes the client's source port only from the gateway (Auth:KnownProxies), which has already checked it
/// against Caddy: the X-Client-Port header from any other direct sender is dropped (FIX-06 4B). Must run before
/// UseForwardedHeaders rewrites the sender.
/// </summary>
public sealed class ClientPortTrustMiddleware(
    RequestDelegate next,
    IOptions<ForwardedHeadersOptions> forwarding
)
{
    /// <summary>The header the gateway passes on and <see cref="HttpRequestOrigin"/> reads.</summary>
    public const string Header = "X-Client-Port";

    public Task InvokeAsync(HttpContext context)
    {
        var headers = context.Request.Headers;
        var forwarded = headers["X-Forwarded-For"].ToString().Split(',')[^1].Trim();
        if (
            !IsKnownProxy(context.Connection.RemoteIpAddress)
            || !IPAddress.TryParse(forwarded, out _)
            || !ushort.TryParse(
                headers[Header].ToString(),
                System.Globalization.NumberStyles.None,
                System.Globalization.CultureInfo.InvariantCulture,
                out var port
            )
            || port == 0
        )
        {
            context.Request.Headers.Remove(Header);
        }
        return next(context);
    }

    private bool IsKnownProxy(IPAddress? sender)
    {
        if (sender is null)
        {
            return false;
        }
        var ip = sender.IsIPv4MappedToIPv6 ? sender.MapToIPv4() : sender;
        var options = forwarding.Value;
        return options.KnownProxies.Contains(ip)
            || options.KnownProxies.Contains(sender)
            || options.KnownNetworks.Any(n => n.Contains(ip));
    }
}
