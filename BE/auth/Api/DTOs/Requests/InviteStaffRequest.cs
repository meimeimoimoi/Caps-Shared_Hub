using System.ComponentModel.DataAnnotations;

namespace Caps.Auth.Api.DTOs.Requests;

public sealed record InviteStaffRequest(
    [Required, EmailAddress, MaxLength(254)] string Email,
    [Required, MaxLength(100)] string FullName,
    [Required, RegularExpression("AUTHOR_REVIEWER|KNOWLEDGE_ADMIN")] string Role
);
