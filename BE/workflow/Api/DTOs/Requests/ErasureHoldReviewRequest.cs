using System.ComponentModel.DataAnnotations;

namespace Caps.Workflow.Api.DTOs.Requests;

/// <summary>The independent reviewer's reason for continuing an approved hold.</summary>
public sealed record ErasureHoldReviewRequest([Required, StringLength(500)] string Reason);
