using Caps.Auth.Domain.Sessions;

namespace Caps.Auth.UnitTests;

public sealed class StaffVerificationTests
{
    [Fact]
    public void Staff_grant_requires_one_independent_admin_and_expires()
    {
        var user = Guid.NewGuid();
        var firstAdmin = Guid.NewGuid();
        var now = DateTimeOffset.UnixEpoch;
        var recovery = StaffRecovery.Request(user, firstAdmin, now);

        Assert.Throws<ArgumentException>(() => StaffRecovery.Request(user, user, now));
        Assert.True(recovery.CanUse(false, now));
        Assert.False(recovery.CanUse(true, now));
        Assert.False(recovery.CanUse(false, now.AddMinutes(15)));
        recovery.Consume(now);
        Assert.False(recovery.CanUse(false, now));
    }

    [Fact]
    public void Backup_is_admin_only_and_consumed_once()
    {
        var now = DateTimeOffset.UnixEpoch;
        var recovery = StaffRecovery.Issue(Guid.NewGuid(), new string('A', 64), now);
        Assert.True(recovery.CanUse(true, now));
        Assert.False(recovery.CanUse(false, now));
        Assert.False(recovery.CanUse(true, now.AddYears(1)));
        recovery.Consume(now);
        Assert.Null(recovery.CodeHash);
        Assert.Equal(now, recovery.UsedAt);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void Recovery_request_requires_a_single_independent_decision(bool approve)
    {
        var now = DateTimeOffset.UtcNow;
        var user = Guid.NewGuid();
        var admin = Guid.NewGuid();
        var request = StaffRecoveryRequest.Submit(user, "LOST", now);
        Assert.Null(request.Approved);
        Assert.Throws<InvalidOperationException>(() => request.Review(user, approve, now));
        request.Review(admin, approve, now);
        Assert.Equal(approve, request.Approved);
        Assert.Equal(admin, request.ReviewedBy);
        Assert.Throws<InvalidOperationException>(() => request.Review(admin, !approve, now));
        Assert.Throws<ArgumentException>(() => StaffRecoveryRequest.Submit(user, "invalid", now));
    }
}
