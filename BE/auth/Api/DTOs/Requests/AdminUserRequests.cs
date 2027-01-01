using System.ComponentModel.DataAnnotations;

namespace Caps.Auth.Api.DTOs.Requests;

/// <summary>Why the account is being locked; shown to the next admin who opens it.</summary>
public sealed record SuspendUserRequest(
    [Required, MaxLength(500)] string Reason,
    bool Immediate = false
);

/// <summary>Why the account is being unlocked; kept in the audit trail.</summary>
public sealed record ReinstateUserRequest([Required, MaxLength(500)] string Reason);

/// <summary>Why a password reset email is being sent; kept in the audit trail.</summary>
public sealed record SendUserPasswordResetRequest([Required, MaxLength(500)] string Reason);

/// <summary>The admin's answer to the owner's explanation when keeping the lock; emailed to them.</summary>
public sealed record KeepLockRequest([Required, MaxLength(500)] string Reply);
