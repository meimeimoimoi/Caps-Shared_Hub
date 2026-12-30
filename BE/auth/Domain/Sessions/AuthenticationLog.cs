using System.Net;
using Caps.Common.Domain;

namespace Caps.Auth.Domain.Sessions;

/// <summary>
/// One authentication or recovery event (FIX-06 item 08, ND 333/2026). Never holds a
/// password, code, token or the email typed in a failed attempt. Kept 12 calendar months from OccurredAt.
/// </summary>
public sealed class AuthenticationLog
{
    private AuthenticationLog() { }

    public Guid Id { get; } = UuidV7.NewGuid();

    /// <summary>The account; null for a failed sign-in with no matching account.</summary>
    public Guid? UserId { get; private set; }
    public string EventType { get; private set; } = default!;
    public DateTimeOffset OccurredAt { get; private set; }
    public IPAddress? IpAddress { get; private set; }

    /// <summary>Source port seen at the trusted entry point; null when it cannot be verified.</summary>
    public int? SourcePort { get; private set; }

    /// <summary>The browser session id (sid): cross-references sessions, cannot authenticate or restore one.</summary>
    public Guid? SessionReference { get; private set; }
    public string Result { get; private set; } = default!;
    public string? AuthMethod { get; private set; }

    /// <summary>Internal cause code, never the error text shown to the user.</summary>
    public string? ReasonCode { get; private set; }
    public string? CorrelationId { get; private set; }

    /// <summary>
    /// Builds an entry; an out-of-range port is stored as null. A revocation an admin performs on someone
    /// else's account keeps no network data: the request's address is the admin's, not the account holder's.
    /// </summary>
    public static AuthenticationLog Record(
        string eventType,
        Guid? userId,
        string? authMethod,
        Guid? sessionReference,
        string? reasonCode,
        IPAddress? ipAddress,
        int? sourcePort,
        string? correlationId,
        DateTimeOffset now
    )
    {
        var byAdmin = reasonCode is Reasons.AdminSuspended or Reasons.StaffRecovery;
        return new()
        {
            EventType = eventType,
            UserId = userId,
            AuthMethod = authMethod,
            SessionReference = sessionReference,
            ReasonCode = reasonCode,
            IpAddress =
                byAdmin ? null
                : ipAddress is { IsIPv4MappedToIPv6: true } ? ipAddress.MapToIPv4()
                : ipAddress,
            SourcePort = !byAdmin && sourcePort is >= 1 and <= 65535 ? sourcePort : null,
            CorrelationId = correlationId is { Length: > 0 and <= 128 } ? correlationId : null,
            Result = eventType is Events.LoginFailed or Events.PasskeyFailed
                ? Results.Failure
                : Results.Success,
            OccurredAt = now,
        };
    }

    /// <summary>Entries at or before this time are due for erasure: 12 calendar months, no extra grace.</summary>
    public static DateTimeOffset ErasureCutoff(DateTimeOffset now) => now.AddMonths(-12);

    /// <summary>What happened.</summary>
    public static class Events
    {
        public const string PasskeyRegistered = "PASSKEY_REGISTERED";
        public const string PasskeyVerified = "PASSKEY_VERIFIED";
        public const string PasskeyFailed = "PASSKEY_FAILED";
        public const string PasskeyRevoked = "PASSKEY_REVOKED";
        public const string PasskeyRecovered = "PASSKEY_RECOVERED";
        public const string BackupIssued = "BACKUP_ISSUED";
        public const string BackupUsed = "BACKUP_USED";
        public const string BackupReplaced = "BACKUP_REPLACED";
        public const string LoginSucceeded = "LOGIN_SUCCEEDED";
        public const string LoginFailed = "LOGIN_FAILED";
        public const string Logout = "LOGOUT";
        public const string SessionRevoked = "SESSION_REVOKED";
    }

    /// <summary>Whether the authentication event succeeded.</summary>
    public static class Results
    {
        public const string Success = "SUCCESS";
        public const string Failure = "FAILURE";
    }

    /// <summary>How the user signed in.</summary>
    public static class Methods
    {
        public const string Passkey = "PASSKEY";
        public const string Backup = "BACKUP";
        public const string Password = "PASSWORD";
        public const string Google = "GOOGLE";
    }

    /// <summary>Why a sign-in failed or every session was revoked.</summary>
    public static class Reasons
    {
        public const string UnknownAccount = "UNKNOWN_ACCOUNT";
        public const string WrongPassword = "WRONG_PASSWORD";
        public const string LockedOut = "LOCKED_OUT";
        public const string NoPassword = "NO_PASSWORD";
        public const string PasswordChanged = "PASSWORD_CHANGED";
        public const string PasswordReset = "PASSWORD_RESET";
        public const string AccountClosed = "ACCOUNT_CLOSED";
        public const string AccountActivated = "ACCOUNT_ACTIVATED";
        public const string RefreshTokenReused = "REFRESH_TOKEN_REUSED";
        public const string SignedOutEverywhere = "SIGNED_OUT_EVERYWHERE";
        public const string AdminSuspended = "ADMIN_SUSPENDED";
        public const string StaffRecovery = "STAFF_RECOVERY";
    }
}
