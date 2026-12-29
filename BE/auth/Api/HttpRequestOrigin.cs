using System.Diagnostics;
using System.Globalization;
using System.Net;
using Caps.Auth.Api.Middleware;
using Caps.Auth.Application.Abstractions.Security;

namespace Caps.Auth.Api;

/// <summary>
/// The current request's origin. The address is the one left by the forwarded-headers middleware, which only
/// trusts Auth:KnownProxies; the port is the gateway's X-Client-Port, already dropped from any other sender.
/// </summary>
public sealed class HttpRequestOrigin(IHttpContextAccessor accessor) : IRequestOrigin
{
    public IPAddress? IpAddress => accessor.HttpContext?.Connection.RemoteIpAddress;

    public int? SourcePort =>
        int.TryParse(
            accessor.HttpContext?.Request.Headers[ClientPortTrustMiddleware.Header].ToString(),
            NumberStyles.None,
            CultureInfo.InvariantCulture,
            out var port
        )
            ? port
            : null;

    public string? CorrelationId =>
        Activity.Current?.TraceId.ToString() ?? accessor.HttpContext?.TraceIdentifier;
}
