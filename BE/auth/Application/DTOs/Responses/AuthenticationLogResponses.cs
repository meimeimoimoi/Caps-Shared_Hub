using Caps.Auth.Application.Common;
using Caps.Auth.Domain.Sessions;

namespace Caps.Auth.Application.DTOs.Responses;

/// <summary>
/// One authentication log entry. The masked view (AuthenticationLogRead) carries a masked address and no port,
/// session reference or trace id.
/// </summary>
public sealed record AuthenticationLogEntryResponse(
    Guid Id,
    Guid? UserId,
    string EventType,
    DateTimeOffset OccurredAt,
    string Result,
    string? AuthMethod,
    string? ReasonCode,
    string? IpAddress
)
{
    public static AuthenticationLogEntryResponse Masked(AuthenticationLog x) =>
        new(
            x.Id,
            x.UserId,
            x.EventType,
            x.OccurredAt,
            x.Result,
            x.AuthMethod,
            x.ReasonCode,
            IpMask.Mask(x.IpAddress)
        );
}

/// <summary>One page of entries, newest first, with the total number of matches.</summary>
public sealed record AuthenticationLogPageResponse(
    IReadOnlyList<AuthenticationLogEntryResponse> Items,
    int Page,
    int PageSize,
    int Total
);

/// <summary>A hold on an account's entries; ReleasedAt is null while it still stops erasure.</summary>
public sealed record AuthenticationLogHoldResponse(
    Guid Id,
    Guid UserId,
    string Reason,
    Guid PlacedBy,
    DateTimeOffset PlacedAt,
    DateTimeOffset? ReleasedAt
)
{
    public static AuthenticationLogHoldResponse Of(AuthenticationLogHold x) =>
        new(x.Id, x.UserId, x.Reason, x.PlacedBy, x.PlacedAt, x.ReleasedAt);
}

/// <summary>One event and any active account holds.</summary>
public sealed record AuthenticationLogInvestigationResponse(
    Guid EntryId,
    string? IpAddress,
    int? SourcePort,
    IReadOnlyList<AuthenticationLogHoldResponse> Holds
);

/// <summary>A row of the account's own sign-in history: masked address, no port or internal reason.</summary>
public sealed record LoginHistoryEntryResponse(
    DateTimeOffset OccurredAt,
    string EventType,
    string Result,
    string? AuthMethod,
    string? IpAddress
);
