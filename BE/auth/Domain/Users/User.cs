using Caps.Auth.Domain.Business;
using Caps.Auth.Domain.Sessions;
using Caps.Auth.Domain.Verification;
using Caps.Common.Domain;

namespace Caps.Auth.Domain.Users;

/// <summary>
/// Account aggregate. State changes only through its methods, so the account rules
/// (lockout, verification, session revocation) cannot be bypassed.
/// </summary>
public sealed class User
{
    private User() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public string Email { get; private set; } = default!;

    /// <summary>Null for Google-only accounts, including pending accounts first verified through Google.</summary>
    public string? PasswordHash { get; private set; }

    /// <summary>Google account id ("sub" claim) once the account signs in with Google.</summary>
    public string? GoogleSubject { get; private set; }
    public string FullName { get; private set; } = default!;
    public string? Phone { get; private set; }
    public int FailedLoginAttempts { get; private set; }
    public DateTimeOffset? LockoutEnd { get; private set; }
    public int TokenVersion { get; private set; }
    public string Status { get; private set; } = UserStatus.PendingVerification;
    public DateTimeOffset? EmailVerifiedAt { get; private set; }

    /// <summary>Why a System Admin locked the account; null unless it is suspended.</summary>
    public string? SuspendedReason { get; private set; }
    public DateTimeOffset? SuspendedAt { get; private set; }
    public Guid? SuspendedBy { get; private set; }
    public DateTimeOffset CreatedAt { get; private set; }
    public DateTimeOffset UpdatedAt { get; private set; }

    public ICollection<UserRole> UserRoles { get; } = [];
    public ICollection<AuthRefreshToken> RefreshTokens { get; } = [];
    public ICollection<VerificationToken> VerificationTokens { get; } = [];
    public BusinessProfile? BusinessProfile { get; }

    public bool IsActive => Status == UserStatus.Active;
    public bool HasPassword => PasswordHash != null;
    public bool IsPendingVerification => Status == UserStatus.PendingVerification;
    public bool IsSuspended => Status == UserStatus.Suspended;

    /// <summary>Active or still waiting for email verification.</summary>
    public bool CanSignIn => IsActive || IsPendingVerification;

    /// <summary>Emails are compared case-insensitively and without surrounding spaces.</summary>
    public static string NormalizeEmail(string email) => email.Trim().ToLowerInvariant();

    /// <summary>Days the suspension email's appeal link stays usable.</summary>
    public const int AppealDays = 7;
    public const int MinAppealLength = 20;
    public const int MaxAppealLength = 2000;

    /// <summary>The owner's explanation of the current suspension; null until they send one.</summary>
    public string? AppealText { get; private set; }
    public DateTimeOffset? AppealedAt { get; private set; }

    /// <summary>The admin's answer when they kept the lock after reading the explanation; null until answered.</summary>
    public string? AppealReply { get; private set; }
    public Guid? AppealAnsweredBy { get; private set; }
    public DateTimeOffset? AppealAnsweredAt { get; private set; }

    /// <summary>New account waiting for email verification; the display name falls back to the email's local part.</summary>
    public static User Register(
        string email,
        string? displayName,
        string passwordHash,
        DateTimeOffset now
    )
    {
        var normalized = NormalizeEmail(email);
        return new()
        {
            Email = normalized,
            FullName = string.IsNullOrWhiteSpace(displayName)
                ? normalized.Split('@')[0]
                : displayName.Trim(),
            PasswordHash = passwordHash,
            CreatedAt = now,
            UpdatedAt = now,
        };
    }

    /// <summary>New account from a Google sign-in: Google already verified the email, so it starts active without a password.</summary>
    public static User RegisterWithGoogle(
        string email,
        string? displayName,
        string googleSubject,
        DateTimeOffset now
    )
    {
        var normalized = NormalizeEmail(email);
        return new()
        {
            Email = normalized,
            FullName = string.IsNullOrWhiteSpace(displayName)
                ? normalized.Split('@')[0]
                : displayName.Trim(),
            GoogleSubject = googleSubject,
            Status = UserStatus.Active,
            EmailVerifiedAt = now,
            CreatedAt = now,
            UpdatedAt = now,
        };
    }

    /// <summary>
    /// Links a Google account whose verified email matches this account; a pending account becomes verified.
    /// An account already linked to another Google account is rejected with the generic credential error.
    /// </summary>
    public void LinkGoogle(string googleSubject, DateTimeOffset now)
    {
        EnsureCanSignIn();
        if (GoogleSubject == googleSubject)
            return;
        if (GoogleSubject != null)
            throw AuthErrors.InvalidCredentials();
        GoogleSubject = googleSubject;
        if (IsPendingVerification)
        {
            // Email ownership does not establish who chose the unverified password.
            PasswordHash = null;
            EmailVerifiedAt = now;
            Status = UserStatus.Active;
        }
        UpdatedAt = now;
    }

    /// <summary>Throws the generic credential error so a blocked account looks like a wrong password.</summary>
    public void EnsureCanSignIn()
    {
        if (!CanSignIn)
            throw AuthErrors.InvalidCredentials();
    }

    public bool IsLockedOut(DateTimeOffset now) => LockoutEnd > now;

    /// <summary>Counts a wrong password; reaching the limit locks the account and restarts the count.</summary>
    public void RecordFailedLogin(int maxAttempts, TimeSpan lockout, DateTimeOffset now)
    {
        FailedLoginAttempts++;
        if (FailedLoginAttempts < maxAttempts)
            return;
        LockoutEnd = now.Add(lockout);
        FailedLoginAttempts = 0;
    }

    /// <summary>Clears failed attempts and any lockout after a correct password.</summary>
    /// <param name="rehashedPassword">Set when the stored hash uses outdated parameters.</param>
    public void RecordSuccessfulLogin(string? rehashedPassword)
    {
        if (rehashedPassword != null)
            PasswordHash = rehashedPassword;
        FailedLoginAttempts = 0;
        LockoutEnd = null;
    }

    public void VerifyEmail(DateTimeOffset now)
    {
        if (!IsPendingVerification)
            throw AuthErrors.AlreadyVerified();
        EmailVerifiedAt = now;
        Status = UserStatus.Active;
        UpdatedAt = now;
    }

    public void ChangePassword(string passwordHash, DateTimeOffset now)
    {
        if (Status is UserStatus.Closing or UserStatus.Closed)
            throw AuthErrors.InvalidCredentials();
        PasswordHash = passwordHash;
        UpdatedAt = now;
    }

    /// <summary>Reset through the emailed link also clears a lockout caused by wrong passwords.</summary>
    public void ResetPassword(string passwordHash, DateTimeOffset now)
    {
        ChangePassword(passwordHash, now);
        FailedLoginAttempts = 0;
        LockoutEnd = null;
    }

    /// <summary>Days between the notice email and the lock, unless an authority asked for it at once (2026-12-29).</summary>
    public const int SuspensionNoticeDays = 5;

    /// <summary>
    /// When an announced lock takes effect; null when none is announced. Until then the account works as usual, and
    /// SuspendedReason and SuspendedBy hold the announced reason and admin.
    /// </summary>
    public DateTimeOffset? SuspendScheduledAt { get; private set; }

    /// <summary>
    /// A System Admin announces a lock: the seller hears of it SuspensionNoticeDays before it takes effect (TMĐT law
    /// art. 17.2(g)); the hourly job then locks the account.
    /// </summary>
    public void ScheduleSuspension(Guid adminUserId, string? reason, DateTimeOffset now)
    {
        if (SuspendScheduledAt is not null)
            throw AuthErrors.SuspensionAlreadyScheduled();
        SuspendedReason = CheckSuspension(adminUserId, reason);
        SuspendedBy = adminUserId;
        SuspendScheduledAt = now.AddDays(SuspensionNoticeDays);
        UpdatedAt = now;
    }

    /// <summary>The admin takes back an announced lock before it takes effect.</summary>
    public void CancelScheduledSuspension(DateTimeOffset now)
    {
        if (SuspendScheduledAt is null)
            throw AuthErrors.SuspensionNotScheduled();
        SuspendedReason = null;
        SuspendedBy = null;
        SuspendScheduledAt = null;
        UpdatedAt = now;
    }

    /// <summary>A System Admin locks the account, with the reason kept for the next admin who looks.</summary>
    public void Suspend(Guid adminUserId, string? reason, DateTimeOffset now)
    {
        var trimmed = CheckSuspension(adminUserId, reason);
        Status = UserStatus.Suspended;
        SuspendedReason = trimmed;
        SuspendedAt = now;
        SuspendedBy = adminUserId;
        SuspendScheduledAt = null;
        AppealText = null;
        AppealedAt = null;
        AppealReply = null;
        AppealAnsweredBy = null;
        AppealAnsweredAt = null;
        UpdatedAt = now;
    }

    /// <summary>
    /// Unlocks the account back to where it was: active, or still waiting for email verification. The reason is
    /// checked here but kept only in the audit trail, since the account no longer carries a lock.
    /// </summary>
    public void Reinstate(string? reason, DateTimeOffset now)
    {
        if (!IsSuspended)
            throw AuthErrors.UserNotSuspended();
        AdminActionReason.Require(reason);
        Status = EmailVerifiedAt is null ? UserStatus.PendingVerification : UserStatus.Active;
        SuspendedReason = null;
        SuspendedAt = null;
        SuspendedBy = null;
        AppealText = null;
        AppealedAt = null;
        AppealReply = null;
        AppealAnsweredBy = null;
        AppealAnsweredAt = null;
        UpdatedAt = now;
    }

    private string CheckSuspension(Guid adminUserId, string? reason)
    {
        if (adminUserId == Id)
            throw AuthErrors.CannotSuspendSelf();
        if (IsSuspended)
            throw AuthErrors.UserAlreadySuspended();
        // A later reinstatement must never reopen an account in the closure workflow.
        EnsureCanSignIn();
        if (string.IsNullOrWhiteSpace(reason))
            throw AuthErrors.SuspendReasonRequired();
        return AdminActionReason.Require(reason);
    }

    /// <summary>Invalidates every access token already issued (they carry the old version).</summary>
    public void RevokeAllSessions() => TokenVersion++;

    /// <summary>Block re-entry separately from disciplinary suspensions while services reconcile obligations.</summary>
    public void BeginClosure(DateTimeOffset now)
    {
        if (!IsActive)
        {
            throw AuthErrors.InvalidCredentials();
        }
        Status = UserStatus.Closing;
        GoogleSubject = null;
        PasswordHash = null;
        Phone = null;
        FullName = "Closed account";
        UpdatedAt = now;
    }

    /// <summary>Removes the remaining contact identifier after all scoped receipts have been reviewed.</summary>
    public void CompleteClosure(Guid alias, DateTimeOffset now)
    {
        if (Status != UserStatus.Closing || alias == Guid.Empty)
            throw AuthErrors.InvalidCredentials();
        Status = UserStatus.Closed;
        Email = $"closed-{alias:N}@account.invalid";
        EmailVerifiedAt = null;
        PasswordHash = null;
        GoogleSubject = null;
        FullName = "Closed account";
        Phone = null;
        LockoutEnd = null;
        FailedLoginAttempts = 0;
        UpdatedAt = now;
    }

    /// <summary>Profile page: the display name is required.</summary>
    public void UpdateProfile(string displayName, string? phone, DateTimeOffset now)
    {
        FullName = displayName.Trim();
        Phone = phone?.Trim();
        UpdatedAt = now;
    }

    /// <summary>The suspended owner explains once per suspension; a System Admin reads it before deciding.</summary>
    public void Appeal(string? text, DateTimeOffset now)
    {
        if (!IsSuspended || AppealedAt != null)
            throw AuthErrors.AppealNotAllowed();
        var trimmed = text?.Trim();
        if (trimmed is not { Length: >= MinAppealLength and <= MaxAppealLength })
            throw AuthErrors.AppealInvalid(MinAppealLength, MaxAppealLength);
        AppealText = trimmed;
        AppealedAt = now;
        UpdatedAt = now;
    }

    /// <summary>
    /// A System Admin read the explanation and keeps the lock, with an answer the owner is emailed; the explanation
    /// then counts as handled. Who decided and when are kept for the audit (advisor 2026-11-28).
    /// </summary>
    public void KeepLock(Guid adminUserId, string? reply, DateTimeOffset now)
    {
        if (!IsSuspended || AppealedAt == null || AppealAnsweredAt != null)
            throw AuthErrors.AppealNotWaiting();
        AppealReply = AdminActionReason.Require(reply);
        AppealAnsweredBy = adminUserId;
        AppealAnsweredAt = now;
        UpdatedAt = now;
    }
}
