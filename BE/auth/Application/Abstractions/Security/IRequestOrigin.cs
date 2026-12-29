using System.Net;

namespace Caps.Auth.Application.Abstractions.Security;

/// <summary>Where the current request came from, as verified at the trusted entry point; all null outside a request.</summary>
public interface IRequestOrigin
{
    IPAddress? IpAddress { get; }

    /// <summary>The client's source port, only when the gateway vouches for it.</summary>
    int? SourcePort { get; }

    /// <summary>Trace id shared with the other services handling the same request.</summary>
    string? CorrelationId { get; }
}
