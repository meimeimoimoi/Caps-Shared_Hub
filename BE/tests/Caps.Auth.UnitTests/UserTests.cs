using Caps.Auth.Domain.Users;
using Caps.Common.Domain;

namespace Caps.Auth.UnitTests;

public sealed class UserTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 13, 8, 0, 0, TimeSpan.Zero);

    private static User NewUser(string? displayName = "Test User") =>
        User.Register("  Someone@Caps.Test ", displayName, "hash", Now);

    [Fact]
    public void Closure_denies_sign_in_without_becoming_an_appealable_suspension()
    {
        var user = NewUser();
        user.VerifyEmail(Now);
        user.BeginClosure(Now);
        Assert.False(user.CanSignIn);
        Assert.False(user.IsSuspended);
        Assert.Null(user.PasswordHash);
        Assert.Null(user.GoogleSubject);
        Assert.Throws<AppException>(() => user.EnsureCanSignIn());
        Assert.Throws<AppException>(() => user.LinkGoogle("fixture", Now));
        Assert.Throws<AppException>(() => user.Suspend(Guid.NewGuid(), "Synthetic reason", Now));
        Assert.Throws<AppException>(() => user.Reinstate("Synthetic reason", Now));
        Assert.Throws<AppException>(() => user.ResetPassword("another", Now));
        Assert.False(user.CanSignIn);
        Assert.Null(user.PasswordHash);
    }

    [Fact]
    public void Register_normalizes_the_email_and_waits_for_verification()
    {
        var user = NewUser();

        Assert.Equal("someone@caps.test", user.Email);
        Assert.Equal(UserStatus.PendingVerification, user.Status);
        Assert.True(user.CanSignIn);
        Assert.False(user.IsActive);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("   ")]
    public void Register_without_a_name_uses_the_email_local_part(string? displayName)
    {
        Assert.Equal("someone", NewUser(displayName).FullName);
    }

    [Fact]
    public void Failed_logins_lock_the_account_at_the_limit_and_restart_the_count()
    {
        var user = NewUser();

        user.RecordFailedLogin(maxAttempts: 3, TimeSpan.FromMinutes(15), Now);
        user.RecordFailedLogin(maxAttempts: 3, TimeSpan.FromMinutes(15), Now);
        Assert.False(user.IsLockedOut(Now));

        user.RecordFailedLogin(maxAttempts: 3, TimeSpan.FromMinutes(15), Now);
        Assert.True(user.IsLockedOut(Now.AddMinutes(14)));
        Assert.False(user.IsLockedOut(Now.AddMinutes(15)));
        Assert.Equal(0, user.FailedLoginAttempts);
    }

    [Fact]
    public void Successful_login_clears_failures_and_stores_a_rehashed_password()
    {
        var user = NewUser();
        user.RecordFailedLogin(maxAttempts: 5, TimeSpan.FromMinutes(15), Now);

        user.RecordSuccessfulLogin("new-hash");

        Assert.Equal(0, user.FailedLoginAttempts);
        Assert.Equal("new-hash", user.PasswordHash);
    }

    [Fact]
    public void Password_reset_also_lifts_a_lockout()
    {
        var user = NewUser();
        user.RecordFailedLogin(maxAttempts: 1, TimeSpan.FromMinutes(15), Now);

        user.ResetPassword("reset-hash", Now);

        Assert.False(user.IsLockedOut(Now));
        Assert.Equal("reset-hash", user.PasswordHash);
    }

    [Fact]
    public void Verifying_the_email_activates_the_account_only_once()
    {
        var user = NewUser();

        user.VerifyEmail(Now);
        var again = Assert.Throws<AppException>(() => user.VerifyEmail(Now));

        Assert.True(user.IsActive);
        Assert.Equal(Now, user.EmailVerifiedAt);
        Assert.Equal("ALREADY_VERIFIED", again.Code);
    }

    [Fact]
    public void Revoking_all_sessions_moves_the_token_version_forward()
    {
        var user = NewUser();
        var before = user.TokenVersion;

        user.RevokeAllSessions();

        Assert.Equal(before + 1, user.TokenVersion);
    }

    [Fact]
    public void Profile_update_trims_the_name_and_phone()
    {
        var user = NewUser();

        user.UpdateProfile("  New Name ", " +84901234567 ", Now);

        Assert.Equal("New Name", user.FullName);
        Assert.Equal("+84901234567", user.Phone);
    }

    [Fact]
    public void Google_registration_starts_active_without_a_password()
    {
        var user = User.RegisterWithGoogle(" Someone@Gmail.com ", "Google User", "sub-1", Now);

        Assert.Equal("someone@gmail.com", user.Email);
        Assert.True(user.IsActive);
        Assert.Equal(Now, user.EmailVerifiedAt);
        Assert.False(user.HasPassword);
        Assert.Equal("sub-1", user.GoogleSubject);
    }

    [Fact]
    public void Linking_google_verifies_a_pending_account()
    {
        var user = NewUser();

        user.LinkGoogle("sub-1", Now);

        Assert.True(user.IsActive);
        Assert.Equal(Now, user.EmailVerifiedAt);
        Assert.Equal("sub-1", user.GoogleSubject);
        Assert.Null(user.PasswordHash);
        Assert.False(user.HasPassword);
    }

    [Fact]
    public void Linking_google_preserves_a_verified_accounts_password()
    {
        var user = NewUser();
        user.VerifyEmail(Now);

        user.LinkGoogle("sub-1", Now);

        Assert.True(user.IsActive);
        Assert.Equal("hash", user.PasswordHash);
        Assert.Equal("sub-1", user.GoogleSubject);
    }

    [Fact]
    public void An_account_cannot_be_linked_to_a_second_google_account()
    {
        var user = NewUser();
        user.LinkGoogle("sub-1", Now);

        user.LinkGoogle("sub-1", Now);
        var other = Assert.Throws<AppException>(() => user.LinkGoogle("sub-2", Now));

        Assert.Equal("INVALID_CREDENTIALS", other.Code);
        Assert.Equal("sub-1", user.GoogleSubject);
    }

    [Theory]
    [InlineData("short")]
    [InlineData("  123456789  ")]
    public void Suspend_rejects_a_reason_under_the_minimum_length(string reason)
    {
        var user = NewUser();

        var error = Assert.Throws<AppException>(() => user.Suspend(Guid.NewGuid(), reason, Now));

        Assert.Equal("ADMIN_REASON_TOO_SHORT", error.Code);
        Assert.False(user.IsSuspended);
    }

    [Fact]
    public void Reinstate_needs_a_reason_and_keeps_the_account_locked_without_one()
    {
        var user = NewUser();
        user.Suspend(Guid.NewGuid(), "  Repeated spam reports  ", Now);
        Assert.Equal("Repeated spam reports", user.SuspendedReason);

        var error = Assert.Throws<AppException>(() => user.Reinstate("ok", Now));
        Assert.Equal("ADMIN_REASON_TOO_SHORT", error.Code);
        Assert.True(user.IsSuspended);

        user.Reinstate("Appeal reviewed and accepted", Now);
        Assert.False(user.IsSuspended);
        Assert.Null(user.SuspendedReason);
    }

    // 2026-12-29: a lock is announced 5 days ahead; the account works until the job applies it
    [Fact]
    public void An_announced_lock_waits_its_notice_and_can_be_taken_back()
    {
        var user = NewUser();
        user.VerifyEmail(Now);
        var admin = Guid.NewGuid();
        user.ScheduleSuspension(admin, "  Asked a client to pay outside  ", Now);

        Assert.False(user.IsSuspended);
        Assert.Equal(Now.AddDays(User.SuspensionNoticeDays), user.SuspendScheduledAt);
        Assert.Equal("Asked a client to pay outside", user.SuspendedReason);
        Assert.Equal(
            "SUSPENSION_ALREADY_SCHEDULED",
            Assert
                .Throws<AppException>(() => user.ScheduleSuspension(admin, "Another reason", Now))
                .Code
        );

        user.CancelScheduledSuspension(Now);
        Assert.Null(user.SuspendScheduledAt);
        Assert.Null(user.SuspendedReason);

        user.ScheduleSuspension(admin, "Asked a client to pay outside", Now);
        user.Suspend(admin, user.SuspendedReason, Now.AddDays(5));
        Assert.True(user.IsSuspended);
        Assert.Null(user.SuspendScheduledAt);
    }

    [Fact]
    public void A_suspended_owner_explains_once_per_suspension()
    {
        var user = NewUser();
        const string text = "  I never asked anyone to pay outside the platform.  ";
        Assert.Equal(
            "APPEAL_NOT_ALLOWED",
            Assert.Throws<AppException>(() => user.Appeal(text, Now)).Code
        );

        user.Suspend(Guid.NewGuid(), "Repeated spam reports", Now);
        Assert.Equal(
            "APPEAL_INVALID",
            Assert.Throws<AppException>(() => user.Appeal("too short", Now)).Code
        );
        user.Appeal(text, Now.AddHours(1));

        Assert.Equal(text.Trim(), user.AppealText);
        Assert.Equal(Now.AddHours(1), user.AppealedAt);
        Assert.Equal(
            "APPEAL_NOT_ALLOWED",
            Assert.Throws<AppException>(() => user.Appeal(text, Now)).Code
        );

        // Keeping the lock needs a real answer, once; then the explanation counts as handled
        var admin = Guid.NewGuid();
        Assert.Equal(
            "ADMIN_REASON_TOO_SHORT",
            Assert.Throws<AppException>(() => user.KeepLock(admin, "no", Now)).Code
        );
        user.KeepLock(admin, "  The case messages show the request  ", Now.AddHours(2));
        Assert.Equal("The case messages show the request", user.AppealReply);
        Assert.Equal(admin, user.AppealAnsweredBy);
        Assert.True(user.IsSuspended);
        Assert.Equal(
            "APPEAL_NOT_WAITING",
            Assert.Throws<AppException>(() => user.KeepLock(admin, "Answered twice here", Now)).Code
        );

        // Reinstating clears it, so a later suspension can be explained again
        user.Reinstate("Appeal reviewed and accepted", Now.AddDays(1));
        Assert.Null(user.AppealText);
        Assert.Null(user.AppealedAt);
        Assert.Null(user.AppealReply);
        Assert.Null(user.AppealAnsweredAt);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("   ")]
    [InlineData("too short")]
    public void Admin_action_reason_requires_ten_characters_after_trimming(string? reason)
    {
        var error = Assert.Throws<AppException>(() => AdminActionReason.Require(reason));

        Assert.Equal("ADMIN_REASON_TOO_SHORT", error.Code);
    }
}
