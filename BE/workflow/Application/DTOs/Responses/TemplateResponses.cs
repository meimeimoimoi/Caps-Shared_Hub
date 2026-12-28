using System.Text.Json;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.DTOs.Responses;

/// <summary>A template users can draft from, with the published version they would use.</summary>
/// <param name="OpenTaxYears">Tax years a review can be booked for, newest first; null outside the booking list.</param>
/// <param name="FilingYears">Those of them whose form asks first filing or Nth supplement; null outside the booking list.</param>
public sealed record TemplateSummaryResponse(
    string Id,
    string Code,
    string Name,
    string? Description,
    string VersionId,
    int VersionNo,
    DateTimeOffset UpdatedAt,
    int TaxYear,
    string[] ExpertFields,
    bool? RequiresChecklist,
    Guid? ChecklistId,
    int[]? OpenTaxYears = null,
    int[]? FilingYears = null
)
{
    public static TemplateSummaryResponse From(Template t, TemplateVersion v) =>
        new(
            t.Id.ToString(),
            t.Code,
            v.Proposal?.Name ?? t.Name,
            v.Proposal is null ? t.Description : v.Proposal.Description,
            v.Id.ToString(),
            v.VersionNo,
            v.CreatedAt,
            v.TaxYear,
            v.Proposal?.ExpertFields ?? t.ExpertFields,
            v.Proposal?.RequiresChecklist,
            v.Proposal?.ChecklistId
        );
}

/// <summary>The fields of a template's published version, to build the input form.</summary>
/// <param name="FieldSchema">The stored JSON array, returned as JSON (not as a string).</param>
/// <param name="HasFile">Whether the version has a sample .docx to show the values in.</param>
/// <param name="GuidanceUrl">An optional guidance document selected for this version.</param>
public sealed record TemplateSchemaResponse(
    string TemplateId,
    string TemplateVersionId,
    int VersionNo,
    JsonElement FieldSchema,
    bool HasFile,
    int TaxYear,
    string? GuidanceUrl
)
{
    public static TemplateSchemaResponse From(TemplateVersion v) =>
        new(
            v.TemplateId.ToString(),
            v.Id.ToString(),
            v.VersionNo,
            JsonSerializer.Deserialize<JsonElement>(v.FieldSchema),
            v.FileKey != null,
            v.TaxYear,
            TemplateLegalMetadata.Read(v.LegalMetadata).GuidanceUrl
        );
}

/// <summary>The template version an admin just saved.</summary>
/// <param name="Status">The version lifecycle state.</param>
public sealed record TemplateVersionResponse(
    string TemplateId,
    string TemplateVersionId,
    int VersionNo,
    string Status,
    int TaxYear,
    Guid Revision
)
{
    public static TemplateVersionResponse From(TemplateVersion v) =>
        new(v.TemplateId.ToString(), v.Id.ToString(), v.VersionNo, v.Status, v.TaxYear, v.Revision);
}

/// <summary>A template in the admin list: its newest version (often a draft) and the version users see.</summary>
/// <param name="LatestStatus">The version lifecycle state.</param>
/// <param name="PublishedVersionNo">The version users draft from; null while none is published.</param>
/// <param name="UpdatedAt">When the newest version was started.</param>
/// <param name="PublishedTaxYear">The tax year of the version users draft from; null while none is published.</param>
public sealed record AdminTemplateSummaryResponse(
    string Id,
    string Code,
    string Name,
    string? Description,
    bool IsActive,
    int LatestVersionNo,
    string LatestStatus,
    int? PublishedVersionNo,
    DateTimeOffset UpdatedAt,
    int? PublishedTaxYear,
    Guid? Revision
)
{
    public static AdminTemplateSummaryResponse From(Template t)
    {
        var latest = t.Versions.MaxBy(v => v.VersionNo);
        var published = t.Versions.FirstOrDefault(v => v.Status == TemplateVersionStatus.Published);
        return new(
            t.Id.ToString(),
            t.Code,
            latest?.Proposal?.Name ?? t.Name,
            latest?.Proposal is null ? t.Description : latest.Proposal.Description,
            t.IsActive,
            latest?.VersionNo ?? 0,
            latest?.Status ?? TemplateVersionStatus.Draft,
            published?.VersionNo,
            latest?.CreatedAt ?? t.CreatedAt,
            published?.TaxYear,
            latest?.Revision
        );
    }
}

/// <summary>A version a system admin approved; Status says whether users still draft from it.</summary>
public sealed record ApprovedTemplateResponse(
    string TemplateId,
    string Code,
    string Name,
    int VersionNo,
    int TaxYear,
    string Status,
    DateTimeOffset DecidedAt
)
{
    public static ApprovedTemplateResponse From(Template t, TemplateVersion v) =>
        new(
            t.Id.ToString(),
            t.Code,
            v.Proposal!.Name,
            v.VersionNo,
            v.TaxYear,
            v.Status,
            v.Proposal.DecidedAt!.Value
        );
}

/// <summary>One version of a template as admins see it, drafts included.</summary>
/// <param name="FieldSchema">The stored JSON array, returned as JSON (not as a string).</param>
/// <param name="HasFile">Whether a sample .docx was uploaded for this version.</param>
/// <param name="LegalMetadata">The stored legal metadata object, returned as JSON.</param>
public sealed record AdminTemplateVersionResponse(
    string Id,
    int VersionNo,
    string Status,
    string CreatedBy,
    DateTimeOffset CreatedAt,
    JsonElement FieldSchema,
    bool HasFile,
    int TaxYear,
    JsonElement LegalMetadata,
    TemplateProposal? Proposal,
    Guid Revision
)
{
    public static AdminTemplateVersionResponse From(TemplateVersion v) =>
        new(
            v.Id.ToString(),
            v.VersionNo,
            v.Status,
            v.CreatedBy.ToString(),
            v.CreatedAt,
            JsonSerializer.Deserialize<JsonElement>(v.FieldSchema),
            v.FileKey != null,
            v.TaxYear,
            JsonSerializer.Deserialize<JsonElement>(v.LegalMetadata),
            v.Proposal,
            v.Revision
        );
}

/// <summary>A template with every version, newest first.</summary>
public sealed record AdminTemplateResponse(
    string Id,
    string Code,
    string Name,
    string? Description,
    bool IsActive,
    DateTimeOffset CreatedAt,
    AdminTemplateVersionResponse[] Versions
)
{
    public static AdminTemplateResponse From(Template t) =>
        new(
            t.Id.ToString(),
            t.Code,
            t.Versions.MaxBy(v => v.VersionNo)?.Proposal?.Name ?? t.Name,
            t.Versions.MaxBy(v => v.VersionNo)?.Proposal is { } p ? p.Description : t.Description,
            t.IsActive,
            t.CreatedAt,
            t.Versions.OrderByDescending(v => v.VersionNo)
                .Select(AdminTemplateVersionResponse.From)
                .ToArray()
        );
}
