using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.DTOs.Responses;

/// <summary>A report about an expert, with what staff did once it is closed.</summary>
/// <param name="CanRefundCase">The expert was locked during this case: staff may close it with a full refund.</param>
public sealed record ExpertReportResponse(
    string Id,
    string ReviewCaseId,
    string ExpertUserId,
    string ReporterUserId,
    string Reason,
    DateTimeOffset CreatedAt,
    string? ClosedBy,
    DateTimeOffset? ClosedAt,
    string? Outcome,
    bool CanRefundCase = false
)
{
    public static ExpertReportResponse From(ExpertReport x, bool canRefundCase = false) =>
        new(
            x.Id.ToString(),
            x.ReviewCaseId.ToString(),
            x.ExpertUserId.ToString(),
            x.ReporterUserId.ToString(),
            x.Reason,
            x.CreatedAt,
            x.ClosedBy?.ToString(),
            x.ClosedAt,
            x.Outcome,
            canRefundCase
        );
}
