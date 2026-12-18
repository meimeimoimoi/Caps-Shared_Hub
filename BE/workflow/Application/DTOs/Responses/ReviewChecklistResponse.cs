using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.DTOs.Responses;

/// <summary>One checklist version with its rows.</summary>
/// <param name="DocumentType">The code of the document template the list belongs to.</param>
/// <param name="DocumentName">The template's name, or its code once the template is gone.</param>
/// <param name="Status">DRAFT, PUBLISHED or DEPRECATED.</param>
public sealed record ReviewChecklistResponse(
    string Id,
    string DocumentType,
    string DocumentName,
    int TaxYear,
    int VersionNo,
    string Status,
    IReadOnlyList<ChecklistItem> Items,
    DateTimeOffset UpdatedAt,
    DateTimeOffset? PublishedAt
)
{
    public static ReviewChecklistResponse From(ReviewChecklist c, string? templateName) =>
        new(
            c.Id.ToString(),
            c.DocumentType,
            templateName ?? c.DocumentType,
            c.TaxYear,
            c.VersionNo,
            c.Status,
            c.Items,
            c.UpdatedAt,
            c.PublishedAt
        );
}
