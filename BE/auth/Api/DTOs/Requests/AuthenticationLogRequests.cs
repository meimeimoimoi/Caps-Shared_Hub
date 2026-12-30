using System.ComponentModel.DataAnnotations;

namespace Caps.Auth.Api.DTOs.Requests;

/// <summary>Inspect one selected event. The caller cannot broaden the scope by account or time.</summary>
public sealed record InvestigateAuthenticationLogsRequest(
    [Required] Guid? EntryId,
    [Required, MaxLength(500)] string Reason
);

/// <summary>Stops the 12-month erasure of one account's entries; the reason goes to the audit trail.</summary>
public sealed record PlaceAuthenticationLogHoldRequest(
    Guid UserId,
    [Required, MaxLength(500)] string Reason
);
