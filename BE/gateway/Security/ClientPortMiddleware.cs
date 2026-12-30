using System.Globalization;
using System.Net;
using Microsoft.Extensions.Options;

namespace Caps.Gateway.Security;

/// <summary>
/// Passes the client's source port (X-Client-Port, written by Caddy from {remote_port}) on only when it can be
/// trusted: the direct sender is a known proxy, it also forwarded the client address the port belongs to, and
/// the value is one port 1-65535. Anything else is dropped, so Auth stores null instead of a guess or a proxy's
/// own port (FIX-06 4B). Must run before UseForwardedHeaders rewrites the sender.
/// </summary>
public sealed class ClientPortMiddleware(
    RequestDelegate next,
    IOptions<ForwardedHeadersOptions> forwarding
)
{
    /// <summary>The header Caddy writes and Auth reads.</summary>
    public const string Header = "X-Client-Port";

    public Task InvokeAsync(HttpContext context)
    {
        var headers = context.Request.Headers;
        // Caddy overwrites the chain with exactly one address for this connection.
        var forwardedFor = headers["X-Forwarded-For"].ToString().Trim();
        if (
            IsKnownProxy(context.Connection.RemoteIpAddress)
            && IPAddress.TryParse(forwardedFor, out _)
            && ushort.TryParse(
                headers[Header].ToString(),
                NumberStyles.None,
                CultureInfo.InvariantCulture,
                out var port
            )
            && port > 0
        )
        {
            headers[Header] = port.ToString(CultureInfo.InvariantCulture);
        }
        else
        {
            headers.Remove(Header);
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
