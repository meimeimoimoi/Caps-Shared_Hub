using Caps.Workflow.Application.Features.Checklists;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Api.DTOs.Requests;

/// <summary>Every row of the checklist for one document type and tax year; rows left out are removed.</summary>
/// <param name="DocumentType">The code of an existing document template.</param>
public sealed record SaveReviewChecklistDraftRequest(
    string? DocumentType,
    int TaxYear,
    ChecklistItem[]? Items
)
{
    public SaveReviewChecklistDraftCommand ToCommand(Guid userId) =>
        new(userId, DocumentType, TaxYear, Items);
}
