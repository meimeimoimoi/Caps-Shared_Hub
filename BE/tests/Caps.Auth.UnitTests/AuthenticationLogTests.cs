using System.Net;
using Caps.Auth.Application.Common;
using Caps.Auth.Domain.Sessions;
using Caps.Common.Domain;

namespace Caps.Auth.UnitTests;

public sealed class AuthenticationLogTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 28, 8, 0, 0, TimeSpan.Zero);

    private static AuthenticationLog Entry(string eventType, IPAddress? ip, int? port) =>
        AuthenticationLog.Record(eventType, null, null, null, null, ip, port, "trace", Now);

    [Fact]
    public void An_entry_keeps_plain_IPv4_and_only_real_ports()
    {
        var mapped = Entry("LOGIN_SUCCEEDED", IPAddress.Parse("::ffff:113.161.10.20"), 0);
        var valid = Entry("LOGIN_FAILED", IPAddress.Parse("113.161.10.20"), 65535);

        Assert.Equal("113.161.10.20", mapped.IpAddress!.ToString());
        Assert.Null(mapped.SourcePort);
        Assert.Equal("SUCCESS", mapped.Result);
        Assert.Equal(65535, valid.SourcePort);
        Assert.Equal("FAILURE", valid.Result);
        Assert.Equal("FAILURE", Entry(AuthenticationLog.Events.PasskeyFailed, null, null).Result);
        Assert.Equal("SUCCESS", Entry(AuthenticationLog.Events.PasskeyVerified, null, null).Result);
        Assert.Null(Entry("LOGOUT", null, 70000).SourcePort);
    }

    [Fact]
    public void An_admin_revocation_keeps_none_of_the_admins_network_data()
    {
        var ip = IPAddress.Parse("113.161.10.20");
        AuthenticationLog Revoked(string reason) =>
            AuthenticationLog.Record(
                AuthenticationLog.Events.SessionRevoked,
                Guid.NewGuid(),
                null,
                null,
                reason,
                ip,
                51234,
                "trace",
                Now
            );

        var suspended = Revoked(AuthenticationLog.Reasons.AdminSuspended);
        var recovered = Revoked(AuthenticationLog.Reasons.StaffRecovery);
        var own = Revoked(AuthenticationLog.Reasons.SignedOutEverywhere);

        Assert.Null(suspended.IpAddress);
        Assert.Null(suspended.SourcePort);
        Assert.Null(recovered.IpAddress);
        Assert.Equal("trace", suspended.CorrelationId);
        Assert.Equal(ip, own.IpAddress);
        Assert.Equal(51234, own.SourcePort);
    }

    [Fact]
    public void Erasure_starts_exactly_12_calendar_months_later()
    {
        Assert.Equal(
            new DateTimeOffset(2025, 12, 28, 8, 0, 0, TimeSpan.Zero),
            AuthenticationLog.ErasureCutoff(Now)
        );
    }

    [Fact]
    public void Masking_hides_the_host_part()
    {
        Assert.Equal("113.161.*.*", IpMask.Mask(IPAddress.Parse("113.161.10.20")));
        Assert.Equal("2001:db8:*", IpMask.Mask(IPAddress.Parse("2001:db8::1")));
        Assert.Null(IpMask.Mask(null));
    }

    [Fact]
    public void A_hold_needs_a_reason_and_keeps_its_first_release()
    {
        var admin = Guid.NewGuid();
        Assert.Throws<AppException>(() =>
            AuthenticationLogHold.Place(Guid.NewGuid(), "short", admin, Now)
        );

        var hold = AuthenticationLogHold.Place(
            Guid.NewGuid(),
            "Police request 12/2026",
            admin,
            Now
        );
        hold.Release(admin, Now.AddDays(1));
        hold.Release(Guid.NewGuid(), Now.AddDays(2));

        Assert.False(hold.IsActive);
        Assert.Equal(admin, hold.ReleasedBy);
        Assert.Equal(Now.AddDays(1), hold.ReleasedAt);
    }
}
