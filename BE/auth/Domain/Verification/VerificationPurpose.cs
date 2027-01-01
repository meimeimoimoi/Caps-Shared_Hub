namespace Caps.Auth.Domain.Verification;

/// <summary>What an emailed token is for; a token only works for its own purpose.</summary>
public static class VerificationPurpose
{
    /// <summary>Link in the verification email.</summary>
    public const string VerifyEmail = "VERIFY_EMAIL";

    /// <summary>6-digit code in the same verification email.</summary>
    public const string VerifyEmailCode = "VERIFY_EMAIL_CODE";

    public const string ResetPassword = "RESET_PASSWORD";
    public const string StaffInvitation = "STAFF_INVITATION";
    public const string StaffRecovery = "STAFF_RECOVERY";
    public const string StaffActivation = "STAFF_ACTIVATION";

    /// <summary>One-time link in the suspension email to the appeal page; also the email's purpose.</summary>
    public const string Appeal = "APPEAL";

    /// <summary>Email only (no token): the admin kept the lock and answered the explanation.</summary>
    public const string AppealAnswered = "APPEAL_ANSWERED";

    /// <summary>Email only (no token): the account was unlocked.</summary>
    public const string AccountReinstated = "ACCOUNT_REINSTATED";

    /// <summary>Email only (no token): the account will be locked on the date given, with the reason.</summary>
    public const string LockNotice = "LOCK_NOTICE";

    /// <summary>Email only (no token): the admin took back an announced lock.</summary>
    public const string LockCancelled = "LOCK_CANCELLED";
}
