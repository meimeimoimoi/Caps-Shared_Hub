using System.Text.Json;

namespace Caps.Workflow.Infrastructure.Documents;

internal sealed record SchemaFieldMeta(
    string Id,
    string Label,
    string? Group,
    string Type,
    string? SemanticRole,
    DocxTemplateFiller.FieldAnchor? Anchor
);

/// <summary>Parses template field schemas (including DOCX anchors) and deduplicates legal citations.</summary>
internal static class DocumentExportParsers
{
    public static List<SchemaFieldMeta> ParseSchemaFields(string? schemaJson)
    {
        var result = new List<SchemaFieldMeta>();
        if (string.IsNullOrWhiteSpace(schemaJson))
        {
            return result;
        }

        try
        {
            using var doc = JsonDocument.Parse(schemaJson);
            if (doc.RootElement.ValueKind != JsonValueKind.Array)
            {
                return result;
            }

            foreach (var item in doc.RootElement.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.Object)
                {
                    continue;
                }

                var id = ReadString(item, "id");
                if (string.IsNullOrWhiteSpace(id))
                {
                    continue;
                }

                result.Add(
                    new SchemaFieldMeta(
                        Id: id,
                        Label: ReadString(item, "label") ?? id,
                        Group: ReadString(item, "group"),
                        Type: ReadString(item, "type") ?? "text",
                        SemanticRole: ReadString(item, "semanticRole"),
                        Anchor: ReadAnchor(item)
                    )
                );
            }
        }
        catch (JsonException)
        {
            // Fall back to raw keys if template schema JSON cannot be parsed
        }

        return result;
    }

    public static List<string> ParseCitations(string? citationsJson)
    {
        var result = new List<string>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (string.IsNullOrWhiteSpace(citationsJson))
        {
            return result;
        }

        try
        {
            using var doc = JsonDocument.Parse(citationsJson);
            if (doc.RootElement.ValueKind != JsonValueKind.Array)
            {
                return result;
            }

            foreach (var item in doc.RootElement.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.Object)
                {
                    continue;
                }

                var docNo =
                    ReadString(item, "document_number")
                    ?? ReadString(item, "doc_number")
                    ?? ReadString(item, "documentNumber");
                var title =
                    ReadString(item, "doc_title")
                    ?? ReadString(item, "document_title")
                    ?? ReadString(item, "title")
                    ?? ReadString(item, "sourceTitle");
                var article = ReadString(item, "article");
                var clause = ReadString(item, "clause");
                var point = ReadString(item, "point");

                var parts = new[] { docNo, title, article, clause, point }
                    .Where(p => !string.IsNullOrWhiteSpace(p))
                    .ToArray();
                if (parts.Length > 0)
                {
                    var formatted = string.Join(" — ", parts);
                    if (seen.Add(formatted))
                    {
                        result.Add(formatted);
                    }
                }
            }
        }
        catch (JsonException)
        {
            // Ignore malformed optional citation metadata during export
        }

        return result;
    }

    private static DocxTemplateFiller.FieldAnchor? ReadAnchor(JsonElement item)
    {
        if (
            !item.TryGetProperty("anchor", out var anchorEl)
            || anchorEl.ValueKind != JsonValueKind.Object
            || !anchorEl.TryGetProperty("block", out var blockEl)
            || blockEl.ValueKind != JsonValueKind.Number
            || !blockEl.TryGetInt32(out var block)
            || block < 0
        )
        {
            return null;
        }

        int[]? cell = null;
        if (
            anchorEl.TryGetProperty("cell", out var cellEl)
            && cellEl.ValueKind == JsonValueKind.Array
        )
        {
            var coords = new List<int>();
            foreach (var c in cellEl.EnumerateArray())
            {
                if (c.ValueKind == JsonValueKind.Number && c.TryGetInt32(out var idx))
                {
                    coords.Add(idx);
                }
            }

            if (coords.Count >= 2)
            {
                cell = [coords[0], coords[1]];
            }
        }

        int? paragraphIndex = null;
        if (
            anchorEl.TryGetProperty("p", out var pEl)
            && pEl.ValueKind == JsonValueKind.Number
            && pEl.TryGetInt32(out var pVal)
            && pVal >= 0
        )
        {
            paragraphIndex = pVal;
        }

        return new DocxTemplateFiller.FieldAnchor(
            block,
            cell,
            paragraphIndex,
            ReadString(anchorEl, "find")
        );
    }

    private static string? ReadString(JsonElement element, string property) =>
        element.TryGetProperty(property, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString()
            : null;
}
