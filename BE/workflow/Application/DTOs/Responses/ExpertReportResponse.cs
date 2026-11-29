using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.DTOs.Responses;

/// <summary>A client's report about an expert, with what staff did once it is closed.</summary>
public sealed record ExpertReportResponse(
    string Id,
    string ReviewCaseId,
    string ExpertUserId,
    string ReporterUserId,
    string Reason,
    DateTimeOffset CreatedAt,
    string? ClosedBy,
    DateTimeOffset? ClosedAt,
    string? Outcome
)
{
    public static ExpertReportResponse From(ExpertReport x) =>
        new(
            x.Id.ToString(),
            x.ReviewCaseId.ToString(),
            x.ExpertUserId.ToString(),
            x.ReporterUserId.ToString(),
            x.Reason,
            x.CreatedAt,
            x.ClosedBy?.ToString(),
            x.ClosedAt,
            x.Outcome
        );
}
