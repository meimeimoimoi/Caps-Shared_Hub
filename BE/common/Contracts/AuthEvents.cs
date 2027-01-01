namespace Caps.Contracts;

// Contracts between services: only add optional fields; never remove or rename a released field.

/// <summary>
/// Asks the notification service to send a verification or password reset email. Published through auth's
/// outbox; expired messages are dropped instead of sent.
/// </summary>
/// <param name="Code">6-digit code entered on the website (verification emails only); null for older messages.</param>
/// <param name="CodeExpiresAt">Code expiry, shorter than the link expiry.</param>
/// <param name="Reason">The admin's text shown in the email: why the account was locked (APPEAL), the answer (APPEAL_ANSWERED) or why it was unlocked (ACCOUNT_REINSTATED).</param>
public sealed record AuthEmailRequestedEvent(
    Guid Id,
    string Email,
    string Purpose,
    string Link,
    DateTimeOffset ExpiresAt,
    string? Code = null,
    DateTimeOffset? CodeExpiresAt = null,
    string? Reason = null
);

/// <summary>
/// An account's status changed (e.g. PENDING_VERIFICATION → ACTIVE). Published by auth through its outbox so
/// other services can keep their own copy, such as the expert Marketplace filter (BR-M01).
/// </summary>
/// <param name="Id">Event id, also used to ignore a redelivered message.</param>
/// <param name="Status">The new account status, same values as the token's account_status claim, or LOCK_SCHEDULED
/// while a lock is announced (the account stays ACTIVE but takes no new work until the lock or its cancel).</param>
/// <param name="Email">The account's email, so the owner can be told of a suspension.</param>
/// <param name="Reason">Why a System Admin suspended the account; null for any other status.</param>
/// <param name="ChangedBy">The System Admin who suspended the account; null for any other status.</param>
public sealed record AccountStatusChangedEvent(
    Guid Id,
    Guid UserId,
    string Status,
    DateTimeOffset ChangedAt,
    string? Email = null,
    string? Reason = null,
    Guid? ChangedBy = null
);

/// <summary>
/// A suspended account's owner sent their explanation. Published by auth through its outbox; the notification
/// service emails the operations inbox (Notifications:DisputeEmail).
/// </summary>
public sealed record AccountAppealedEvent(
    Guid Id,
    Guid UserId,
    string Email,
    string? Reason,
    string Appeal,
    DateTimeOffset OccurredAt
);

/// <summary>Notifies the affected staff member of a passkey recovery request or approval.</summary>
public sealed record StaffPasskeyRecoveryNoticeEvent(
    Guid Id,
    Guid UserId,
    string Email,
    bool Approved,
    DateTimeOffset OccurredAt,
    bool Rejected = false,
    string? StaffName = null,
    string? StaffEmail = null,
    string? StaffRole = null,
    string? Reason = null
);
