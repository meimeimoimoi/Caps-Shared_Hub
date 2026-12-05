using System.Text.Json;

namespace Caps.Workflow.Application.Abstractions.Documents;

/// <summary>Request payload for generating a document draft through the Python AI service.</summary>
public sealed record AiDraftRequest(
    Guid DocumentId,
    string SnapshotDataJson,
    string? TemplateSchemaJson,
    DateOnly PeriodStart,
    DateOnly PeriodEnd,
    AiTemplateContext? TemplateContext = null
);

/// <summary>What the admin declared about the template, so the AI does not infer the form's purpose or legal setting.</summary>
public sealed record AiTemplateContext(
    string Name,
    string? Description,
    int TaxYear,
    string? Purpose,
    IReadOnlyList<string> Topics,
    IReadOnlyList<string> AnchorDocuments
);

/// <summary>Structured grounding or integrity issue returned by the Python AI drafting service.</summary>
public sealed record AiDraftIssue(
    string Code,
    string Type,
    string Severity,
    string Description,
    string? FieldId = null,
    string? CitationId = null
);

/// <summary>Response returned by the Python AI drafting service.</summary>
public sealed record AiDraftResponse(
    JsonElement Content,
    string ContentHash,
    bool HasUnauthorizedNumbers,
    IReadOnlyList<string> UnauthorizedNumbers,
    JsonElement Citations,
    bool HasGroundingIssues = false,
    IReadOnlyList<AiDraftIssue>? Issues = null
);

/// <summary>Client interface for generating document drafts through the Python AI service.</summary>
public interface IAiDraftingClient
{
    Task<AiDraftResponse> GenerateDraftAsync(
        AiDraftRequest request,
        CancellationToken ct = default
    );
}
