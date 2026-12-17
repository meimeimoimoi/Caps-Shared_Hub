using System.ComponentModel.DataAnnotations;

namespace Caps.Workflow.Api.DTOs.Requests;

/// <summary>The admin's decision on a report (CONFIRMED or NOT_AN_ERROR) and an optional reply.</summary>
public sealed record ResolveChatAnswerReportRequest(
    [Required, MaxLength(16)] string Status,
    [MaxLength(2000)] string? Reply
);
