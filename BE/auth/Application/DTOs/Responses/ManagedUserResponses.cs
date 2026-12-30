namespace Caps.Auth.Application.DTOs.Responses;

/// <summary>One account as the System Admin sees it.</summary>
/// <param name="Roles">Role codes, e.g. USER, EXPERT.</param>
/// <param name="LastSignInAt">When the newest session started; null when the account never signed in.</param>
/// <param name="SuspendedReason">Why the account is locked, or will be once SuspendScheduledAt comes.</param>
/// <param name="SuspendScheduledAt">When an announced lock takes effect; null when none is announced.</param>
/// <param name="AppealReply">The admin's answer when they kept the lock; null until answered.</param>
/// <param name="AppealText">The owner's explanation of the current suspension; null until they send one.</param>
public sealed record ManagedUserResponse(
    string Id,
    string Email,
    string FullName,
    string[] Roles,
    string Status,
    DateTimeOffset CreatedAt,
    DateTimeOffset? LastSignInAt,
    string? SuspendedReason,
    DateTimeOffset? SuspendedAt,
    string? Phone = null,
    string? AppealText = null,
    DateTimeOffset? AppealedAt = null,
    string? AppealReply = null,
    DateTimeOffset? AppealAnsweredAt = null,
    DateTimeOffset? SuspendScheduledAt = null
);

/// <summary>A page of accounts, newest first.</summary>
public sealed record ManagedUserPageResponse(
    ManagedUserResponse[] Items,
    int Page,
    int PageSize,
    int Total
);
