using System.Text.Json;
using Caps.Workflow.Application.Features.Templates;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Api.DTOs.Requests;

/// <summary>A template (matched by <c>code</c>) and the field schema for its draft version.</summary>
/// <param name="FieldSchema">A non-empty JSON array of field objects.</param>
/// <param name="TaxYear">The tax year the form applies to; omitted keeps the previous version's year.</param>
/// <param name="LegalMetadata">
/// The form's legal setting for the AI: <c>{ purpose, topics[], anchorDocuments[], expertReviewTriggers[{ when, message }] }</c>,
/// each key optional; <c>when</c> compares fields, e.g. <c>c3a &gt; 0</c> or <c>kind == 'Có'</c>. Omitted keeps the previous version's.
/// </param>
public sealed record SaveTemplateDraftRequest(
    string? Code,
    string? Name,
    string? Description,
    JsonElement? FieldSchema,
    int? TaxYear,
    JsonElement? LegalMetadata = null,
    Guid? ExpectedRevision = null,
    string[]? ExpertFields = null,
    bool? RequiresChecklist = null,
    ChecklistItem[]? Items = null,
    bool KeepFile = false,
    bool? AsksFiling = null
)
{
    public SaveTemplateDraftCommand ToCommand(Guid userId) =>
        new(
            userId,
            Code,
            Name,
            Description,
            FieldSchema?.GetRawText(),
            TaxYear,
            LegalMetadata?.GetRawText(),
            ExpectedRevision,
            ExpertFields,
            RequiresChecklist,
            Items,
            KeepFile,
            AsksFiling
        );
}

public sealed record SubmitTemplateRequest(Guid ExpectedRevision);

public sealed record TemplateDecisionRequest(
    Guid ExpectedRevision,
    string Decision,
    string? Reason
);
