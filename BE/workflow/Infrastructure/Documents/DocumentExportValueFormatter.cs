using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Caps.Workflow.Infrastructure.Documents;

/// <summary>Merges JSON draft/snapshot values and formats scalar values for template fills and structured exports.</summary>
internal static class DocumentExportValueFormatter
{
    private static readonly Regex IsoDateRegex = new(
        @"^(\d{4})-(\d{2})-(\d{2})$",
        RegexOptions.Compiled
    );

    private static readonly Regex DigitsOnlyRegex = new(@"^\d+$", RegexOptions.Compiled);

    private static readonly Dictionary<string, string> FriendlyLabels = new(
        StringComparer.OrdinalIgnoreCase
    )
    {
        ["noi_dung_giai_trinh"] = "Nội dung giải trình",
        ["can_cu_phap_ly"] = "Căn cứ pháp lý",
    };

    public static Dictionary<string, JsonElement> BuildMergedValues(
        string? primaryJson,
        string? fallbackSnapshotJson,
        IReadOnlySet<string>? fallbackFields = null
    )
    {
        var merged = new Dictionary<string, JsonElement>(StringComparer.OrdinalIgnoreCase);

        void MergeObject(string? json, IReadOnlySet<string>? allowedFields = null)
        {
            if (string.IsNullOrWhiteSpace(json))
            {
                return;
            }

            try
            {
                using var doc = JsonDocument.Parse(json);
                if (doc.RootElement.ValueKind != JsonValueKind.Object)
                {
                    return;
                }

                foreach (var prop in doc.RootElement.EnumerateObject())
                {
                    if (allowedFields?.Contains(prop.Name) == false)
                        continue;
                    if (IsEmpty(prop.Value) && merged.ContainsKey(prop.Name))
                    {
                        continue;
                    }

                    merged[prop.Name] = prop.Value.Clone();
                }
            }
            catch (JsonException)
            {
                // Ignore malformed JSON during export fallback merge
            }
        }

        MergeObject(fallbackSnapshotJson, fallbackFields);
        MergeObject(primaryJson);
        return merged;
    }

    public static DocxTemplateFiller.AnchoredFill? BuildAnchoredFill(
        SchemaFieldMeta field,
        JsonElement rawVal
    )
    {
        if (
            field.Anchor is null
            || rawVal.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined
        )
        {
            return null;
        }

        var rawText = rawVal.ValueKind switch
        {
            JsonValueKind.True => "true",
            JsonValueKind.False => "false",
            _ => rawVal.ToString().Trim(),
        };

        if (string.IsNullOrEmpty(rawText))
        {
            return null;
        }

        if (string.Equals(field.Type, "checkbox", StringComparison.OrdinalIgnoreCase))
        {
            var isChecked = string.Equals(rawText, "true", StringComparison.OrdinalIgnoreCase);
            return new DocxTemplateFiller.AnchoredFill(
                field.Anchor,
                [isChecked ? DocxTemplateFiller.CheckedBox : DocxTemplateFiller.UncheckedBox],
                IsCheckbox: true
            );
        }

        if (string.Equals(field.Type, "date", StringComparison.OrdinalIgnoreCase))
        {
            var dateMatch = IsoDateRegex.Match(rawText);
            if (dateMatch.Success)
            {
                return new DocxTemplateFiller.AnchoredFill(
                    field.Anchor,
                    [
                        dateMatch.Groups[3].Value,
                        dateMatch.Groups[2].Value,
                        dateMatch.Groups[1].Value,
                    ],
                    IsCheckbox: false
                );
            }
        }

        if (
            string.Equals(field.Type, "money", StringComparison.OrdinalIgnoreCase)
            && DigitsOnlyRegex.IsMatch(rawText)
            && decimal.TryParse(
                rawText,
                NumberStyles.Integer,
                CultureInfo.InvariantCulture,
                out var amount
            )
        )
        {
            var vi = CultureInfo.GetCultureInfo("vi-VN");
            return new DocxTemplateFiller.AnchoredFill(
                field.Anchor,
                [amount.ToString("#,##0", vi)],
                IsCheckbox: false
            );
        }

        return new DocxTemplateFiller.AnchoredFill(field.Anchor, [rawText], IsCheckbox: false);
    }

    public static void AppendRawFallback(string rawJson, List<ExportEntry> entries)
    {
        try
        {
            using var jsonDoc = JsonDocument.Parse(rawJson);
            WalkElement(jsonDoc.RootElement, null, entries, depth: 0);
        }
        catch (JsonException)
        {
            entries.Add(new ExportEntry(0, null, rawJson));
        }
    }

    public static void WalkElement(
        JsonElement element,
        string? label,
        List<ExportEntry> entries,
        int depth
    )
    {
        switch (element.ValueKind)
        {
            case JsonValueKind.Object:
                if (!string.IsNullOrWhiteSpace(label))
                {
                    entries.Add(new ExportEntry(depth, FormatLabel(label), null));
                }

                foreach (var prop in element.EnumerateObject())
                {
                    WalkElement(prop.Value, prop.Name, entries, depth + 1);
                }
                break;

            case JsonValueKind.Array:
                if (!string.IsNullOrWhiteSpace(label))
                {
                    entries.Add(new ExportEntry(depth, FormatLabel(label), null));
                }

                var index = 1;
                foreach (var item in element.EnumerateArray())
                {
                    if (item.ValueKind is JsonValueKind.Object or JsonValueKind.Array)
                    {
                        WalkElement(item, $"Item {index}", entries, depth + 1);
                    }
                    else
                    {
                        entries.Add(new ExportEntry(depth + 1, $"{index}.", FormatScalar(item)));
                    }

                    index++;
                }
                break;

            default:
                entries.Add(
                    new ExportEntry(
                        depth,
                        string.IsNullOrWhiteSpace(label) ? null : FormatLabel(label),
                        FormatScalar(element)
                    )
                );
                break;
        }
    }

    public static bool IsEmpty(JsonElement value) =>
        value.ValueKind switch
        {
            JsonValueKind.Null or JsonValueKind.Undefined => true,
            JsonValueKind.String => string.IsNullOrWhiteSpace(value.GetString()),
            _ => false,
        };

    public static string FormatLabel(string raw) =>
        FriendlyLabels.TryGetValue(raw.Trim(), out var friendly)
            ? friendly
            : raw.Replace('_', ' ').Trim();

    public static string FormatScalar(
        JsonElement element,
        string? fieldType = null,
        string? semanticRole = null
    )
    {
        if (element.ValueKind == JsonValueKind.Null)
        {
            return "-";
        }

        if (element.ValueKind == JsonValueKind.True)
        {
            return "Có";
        }

        if (element.ValueKind == JsonValueKind.False)
        {
            return "Không";
        }

        var raw = element.ToString();
        if (
            string.Equals(fieldType, "money", StringComparison.OrdinalIgnoreCase)
            && decimal.TryParse(
                raw,
                NumberStyles.Number,
                CultureInfo.InvariantCulture,
                out var amount
            )
        )
        {
            if (string.Equals(semanticRole, "tax_rate", StringComparison.OrdinalIgnoreCase))
            {
                return $"{amount.ToString("0.##", CultureInfo.InvariantCulture)}%";
            }

            var vi = CultureInfo.GetCultureInfo("vi-VN");
            return $"{amount.ToString("#,##0.##", vi)} VND";
        }

        return raw;
    }
}
