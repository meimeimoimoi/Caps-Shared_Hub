using Caps.Auth.Domain.Sessions;

namespace Caps.Auth.UnitTests;

public sealed class StaffVerificationTests
{
    [Fact]
    public void Recovery_requires_an_independent_administrator_before_expiry()
    {
        var user = Guid.NewGuid();
        var firstAdmin = Guid.NewGuid();
        var secondAdmin = Guid.NewGuid();
        var now = DateTimeOffset.UnixEpoch;
        var recovery = StaffRecovery.Request(user, firstAdmin, now);

        Assert.False(recovery.Approve(user, "fake", now));
        Assert.False(recovery.Approve(firstAdmin, "fake", now));
        Assert.False(recovery.Approve(secondAdmin, "fake", recovery.ExpiresAt));
        Assert.True(recovery.Approve(secondAdmin, "fake", now));
        Assert.False(recovery.Approve(Guid.NewGuid(), "fake", now));
        recovery.Consume(now);
        Assert.Null(recovery.CodeHash);
        Assert.Equal(now, recovery.UsedAt);
    }
}
