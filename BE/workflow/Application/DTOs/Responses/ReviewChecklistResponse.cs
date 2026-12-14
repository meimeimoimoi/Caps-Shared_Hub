using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.DTOs.Responses;

/// <summary>One checklist version with its rows.</summary>
/// <param name="Status">DRAFT, PUBLISHED or DEPRECATED.</param>
public sealed record ReviewChecklistResponse(
    string Id,
    string DocumentType,
    int TaxYear,
    int VersionNo,
    string Status,
    IReadOnlyList<ChecklistItem> Items,
    DateTimeOffset UpdatedAt,
    DateTimeOffset? PublishedAt
)
{
    public static ReviewChecklistResponse From(ReviewChecklist c) =>
        new(
            c.Id.ToString(),
            c.DocumentType,
            c.TaxYear,
            c.VersionNo,
            c.Status,
            c.Items,
            c.UpdatedAt,
            c.PublishedAt
        );
}
