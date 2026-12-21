using System.ComponentModel.DataAnnotations;

namespace Caps.Auth.Api.DTOs.Requests;

public sealed record LocalClosureRequest(
    [Required, MaxLength(256)] string CurrentPassword,
    Guid TrackingKey,
    bool Confirm
);

public sealed record ClosureDecisionRequest(
    Guid Ticket,
    Guid Id,
    Guid Evidence,
    [MaxLength(20)] string Service,
    [MaxLength(40)] string Reason,
    [Range(0, 20)] int Days,
    bool? Approve
);
