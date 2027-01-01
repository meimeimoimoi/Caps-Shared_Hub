using System.ComponentModel.DataAnnotations;

namespace Caps.Auth.Api.DTOs.Requests;

public sealed record ChangeStaffPolicyRequest(
    [Required] bool? Enabled,
    [Required] long? Version,
    [Required, MaxLength(500)] string Reason
);
