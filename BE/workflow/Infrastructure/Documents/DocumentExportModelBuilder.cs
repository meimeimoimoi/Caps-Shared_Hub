using System.Globalization;
using System.Text.Json;
using Caps.Workflow.Domain.Workspace;
using DomainDocument = Caps.Workflow.Domain.Workspace.Document;

namespace Caps.Workflow.Infrastructure.Documents;

internal sealed record ExportEntry(int Depth, string? Label, string? Value);

internal sealed record DocumentExportModel(
    string Title,
    string Period,
    string VersionLabel,
    string? Assessment,
    string ContentHash,
    string CreatedAt,
    IReadOnlyList<ExportEntry> Entries,
    IReadOnlyList<ExportEntry> ExtraEntries,
    IReadOnlyList<string> Citations
);

/// <summary>Builds template fill datasets and fallback export models from document versions and snapshots.</summary>
internal static class DocumentExportModelBuilder
{
    public static (
        IReadOnlyList<DocxTemplateFiller.AnchoredFill> Fills,
        DocxTemplateFiller.AppendixData Appendix
    ) BuildTemplateFillData(
        DomainDocument document,
        DocumentVersion version,
        string? templateFieldSchemaJson,
        string? snapshotInputJson
    )
    {
        var schemaFields = DocumentExportParsers.ParseSchemaFields(templateFieldSchemaJson);
        var mergedValues = DocumentExportValueFormatter.BuildMergedValues(
            version.DraftContent() ?? version.Content,
            snapshotInputJson,
            SnapshotFields(templateFieldSchemaJson)
        );
        var citations = DocumentExportParsers.ParseCitations(version.Citations);

        var anchoredIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var fills = new List<DocxTemplateFiller.AnchoredFill>();

        foreach (var field in schemaFields)
        {
            if (field.Anchor is null || !mergedValues.TryGetValue(field.Id, out var rawVal))
            {
                continue;
            }

            var fill = DocumentExportValueFormatter.BuildAnchoredFill(field, rawVal);
            if (fill is null)
            {
                continue;
            }

            anchoredIds.Add(field.Id);
            fills.Add(fill);
        }

        var extraEntries = BuildUnanchoredAppendixEntries(schemaFields, mergedValues, anchoredIds);
        var appendix = new DocxTemplateFiller.AppendixData(
            Title: document.Title,
            Period: FormatPeriod(document),
            VersionLabel: FormatVersionLabel(version),
            Assessment: version.DraftAssessment,
            ContentHash: version.ContentHash,
            CreatedAt: FormatCreatedAt(version),
            ExtraEntries: extraEntries,
            Citations: citations
        );

        return (fills, appendix);
    }

    public static DocumentExportModel BuildFallbackModel(
        DomainDocument document,
        DocumentVersion version,
        string? templateFieldSchemaJson,
        string? snapshotInputJson
    )
    {
        var schemaFields = DocumentExportParsers.ParseSchemaFields(templateFieldSchemaJson);
        var mergedValues = DocumentExportValueFormatter.BuildMergedValues(
            version.DraftContent() ?? version.Content,
            snapshotInputJson,
            SnapshotFields(templateFieldSchemaJson)
        );
        var citations = DocumentExportParsers.ParseCitations(version.Citations);

        var fieldEntries = new List<ExportEntry>();
        var extraEntries = new List<ExportEntry>();

        if (mergedValues.Count > 0)
        {
            if (schemaFields.Count > 0)
            {
                AppendSchemaOrderedEntries(mergedValues, schemaFields, fieldEntries, extraEntries);
            }
            else
            {
                foreach (var (key, value) in mergedValues)
                {
                    DocumentExportValueFormatter.WalkElement(value, key, fieldEntries, depth: 0);
                }
            }
        }
        else if (!string.IsNullOrWhiteSpace(version.Content))
        {
            DocumentExportValueFormatter.AppendRawFallback(version.Content, fieldEntries);
        }

        return new DocumentExportModel(
            Title: document.Title,
            Period: FormatPeriod(document),
            VersionLabel: FormatVersionLabel(version),
            Assessment: version.DraftAssessment,
            ContentHash: version.ContentHash,
            CreatedAt: FormatCreatedAt(version),
            Entries: fieldEntries,
            ExtraEntries: extraEntries,
            Citations: citations
        );
    }

    private static HashSet<string>? SnapshotFields(string? schema) =>
        TemplateFields
            .TryParse(schema)
            ?.Where(field => field.FillMode == FieldFillMode.UserInput)
            .Select(field => field.Id)
            .ToHashSet(StringComparer.Ordinal);

    private static List<DocxTemplateFiller.AppendixEntry> BuildUnanchoredAppendixEntries(
        IReadOnlyList<SchemaFieldMeta> schemaFields,
        Dictionary<string, JsonElement> mergedValues,
        HashSet<string> anchoredIds
    )
    {
        var extraEntries = new List<DocxTemplateFiller.AppendixEntry>();
        var emitted = new HashSet<string>(anchoredIds, StringComparer.OrdinalIgnoreCase);
        string? currentGroup = null;

        foreach (var field in schemaFields)
        {
            if (
                emitted.Contains(field.Id)
                || !mergedValues.TryGetValue(field.Id, out var value)
                || DocumentExportValueFormatter.IsEmpty(value)
            )
            {
                continue;
            }

            emitted.Add(field.Id);
            if (
                !string.IsNullOrWhiteSpace(field.Group)
                && !string.Equals(currentGroup, field.Group, StringComparison.Ordinal)
            )
            {
                currentGroup = field.Group;
                extraEntries.Add(new DocxTemplateFiller.AppendixEntry(0, currentGroup, null));
            }

            var tmp = new List<ExportEntry>();
            if (value.ValueKind is JsonValueKind.Object or JsonValueKind.Array)
            {
                DocumentExportValueFormatter.WalkElement(value, field.Label, tmp, depth: 1);
            }
            else
            {
                tmp.Add(
                    new ExportEntry(
                        1,
                        field.Label,
                        DocumentExportValueFormatter.FormatScalar(
                            value,
                            field.Type,
                            field.SemanticRole
                        )
                    )
                );
            }

            extraEntries.AddRange(
                tmp.Select(e => new DocxTemplateFiller.AppendixEntry(e.Depth, e.Label, e.Value))
            );
        }

        foreach (var (key, value) in mergedValues)
        {
            if (emitted.Contains(key) || DocumentExportValueFormatter.IsEmpty(value))
            {
                continue;
            }

            var tmp = new List<ExportEntry>();
            DocumentExportValueFormatter.WalkElement(value, key, tmp, depth: 0);
            extraEntries.AddRange(
                tmp.Select(e => new DocxTemplateFiller.AppendixEntry(e.Depth, e.Label, e.Value))
            );
        }

        return extraEntries;
    }

    private static void AppendSchemaOrderedEntries(
        Dictionary<string, JsonElement> props,
        IReadOnlyList<SchemaFieldMeta> schemaFields,
        List<ExportEntry> fieldEntries,
        List<ExportEntry> extraEntries
    )
    {
        var emitted = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        string? currentGroup = null;

        foreach (var field in schemaFields)
        {
            if (
                !props.TryGetValue(field.Id, out var value)
                || DocumentExportValueFormatter.IsEmpty(value)
            )
            {
                continue;
            }

            emitted.Add(field.Id);
            if (
                !string.IsNullOrWhiteSpace(field.Group)
                && !string.Equals(currentGroup, field.Group, StringComparison.Ordinal)
            )
            {
                currentGroup = field.Group;
                fieldEntries.Add(new ExportEntry(0, currentGroup, null));
            }

            if (value.ValueKind is JsonValueKind.Object or JsonValueKind.Array)
            {
                DocumentExportValueFormatter.WalkElement(
                    value,
                    field.Label,
                    fieldEntries,
                    depth: 1
                );
            }
            else
            {
                fieldEntries.Add(
                    new ExportEntry(
                        1,
                        field.Label,
                        DocumentExportValueFormatter.FormatScalar(
                            value,
                            field.Type,
                            field.SemanticRole
                        )
                    )
                );
            }
        }

        foreach (var (name, value) in props)
        {
            if (emitted.Contains(name) || DocumentExportValueFormatter.IsEmpty(value))
            {
                continue;
            }

            DocumentExportValueFormatter.WalkElement(value, name, extraEntries, depth: 0);
        }
    }

    private static string FormatPeriod(DomainDocument document) =>
        $"{document.PeriodStart:dd/MM/yyyy} – {document.PeriodEnd:dd/MM/yyyy}";

    private static string FormatVersionLabel(DocumentVersion version) =>
        $"v{version.VersionNo} ({version.VersionType})";

    private static string FormatCreatedAt(DocumentVersion version) =>
        version.CreatedAt.ToString("yyyy-MM-dd HH:mm 'UTC'", CultureInfo.InvariantCulture);
}
