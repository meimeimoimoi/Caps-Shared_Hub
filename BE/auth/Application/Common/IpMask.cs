using System.Net;
using System.Net.Sockets;

namespace Caps.Auth.Application.Common;

/// <summary>Hides the host part of an address for views without investigation rights.</summary>
public static class IpMask
{
    /// <summary>IPv4 keeps its first two octets (113.161.*.*); IPv6 its first two groups (2001:db8:*).</summary>
    public static string? Mask(IPAddress? address)
    {
        if (address is null)
            return null;
        var bytes = address.GetAddressBytes();
        return address.AddressFamily == AddressFamily.InterNetwork
            ? $"{bytes[0]}.{bytes[1]}.*.*"
            : $"{(bytes[0] << 8) | bytes[1]:x}:{(bytes[2] << 8) | bytes[3]:x}:*";
    }
}
