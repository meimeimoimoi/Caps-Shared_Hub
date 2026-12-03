using System.Globalization;
using System.Text.Json;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Domain.Workspace;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Wordprocessing;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;
using DomainDocument = Caps.Workflow.Domain.Workspace.Document;
using PdfDocument = QuestPDF.Fluent.Document;
using WordBody = DocumentFormat.OpenXml.Wordprocessing.Body;
using WordDocument = DocumentFormat.OpenXml.Wordprocessing.Document;

namespace Caps.Workflow.Infrastructure.Documents;

/// <summary>Renders structured document versions (AI drafts and expert reviews) into PDF and DOCX files.</summary>
public sealed class DocumentFileExporter : IDocumentFileExporter
{
    static DocumentFileExporter()
    {
        QuestPDF.Settings.License = LicenseType.Community;
    }

    public byte[] Export(
        DomainDocument document,
        DocumentVersion version,
        string format,
        string? templateFieldSchemaJson = null
    )
    {
        var model = BuildExportModel(document, version, templateFieldSchemaJson);
        return string.Equals(format, "docx", StringComparison.OrdinalIgnoreCase)
            ? RenderDocx(model)
            : RenderPdf(model);
    }

    private static ExportModel BuildExportModel(
        DomainDocument document,
        DocumentVersion version,
        string? templateFieldSchemaJson
    )
    {
        var entries = new List<ExportEntry>();
        var schemaFields = ParseSchemaFields(templateFieldSchemaJson);
        AppendJsonEntries(version.Content, schemaFields, entries);
        var citations = ParseCitations(version.Citations);

        return new ExportModel(
            Title: document.Title,
            Period: $"{document.PeriodStart:dd/MM/yyyy} – {document.PeriodEnd:dd/MM/yyyy}",
            VersionLabel: $"v{version.VersionNo} ({version.VersionType})",
            Assessment: version.DraftAssessment,
            ContentHash: version.ContentHash,
            CreatedAt: version.CreatedAt.ToString(
                "yyyy-MM-dd HH:mm 'UTC'",
                CultureInfo.InvariantCulture
            ),
            Entries: entries,
            Citations: citations
        );
    }

    private static List<SchemaFieldMeta> ParseSchemaFields(string? schemaJson)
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

                var label = ReadString(item, "label") ?? id;
                var group = ReadString(item, "group");
                var type = ReadString(item, "type") ?? "text";
                var semanticRole = ReadString(item, "semanticRole");
                result.Add(new SchemaFieldMeta(id, label, group, type, semanticRole));
            }
        }
        catch (JsonException)
        {
            // Fall back to raw keys if template schema JSON cannot be parsed
        }

        return result;
    }

    private static void AppendJsonEntries(
        string rawJson,
        IReadOnlyList<SchemaFieldMeta> schemaFields,
        List<ExportEntry> entries
    )
    {
        if (string.IsNullOrWhiteSpace(rawJson))
        {
            return;
        }

        try
        {
            using var jsonDoc = JsonDocument.Parse(rawJson);
            var root = jsonDoc.RootElement;
            if (root.ValueKind == JsonValueKind.Object && schemaFields.Count > 0)
            {
                AppendSchemaOrderedEntries(root, schemaFields, entries);
                return;
            }

            WalkElement(root, null, entries, depth: 0);
        }
        catch (JsonException)
        {
            entries.Add(new ExportEntry(0, null, rawJson));
        }
    }

    private static void AppendSchemaOrderedEntries(
        JsonElement root,
        IReadOnlyList<SchemaFieldMeta> schemaFields,
        List<ExportEntry> entries
    )
    {
        var props = new Dictionary<string, JsonElement>(StringComparer.OrdinalIgnoreCase);
        foreach (var prop in root.EnumerateObject())
        {
            props[prop.Name] = prop.Value;
        }

        var emitted = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        string? currentGroup = null;

        foreach (var field in schemaFields)
        {
            if (!props.TryGetValue(field.Id, out var value))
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
                entries.Add(new ExportEntry(0, currentGroup, null));
            }

            if (value.ValueKind is JsonValueKind.Object or JsonValueKind.Array)
            {
                WalkElement(value, field.Label, entries, depth: 1);
            }
            else
            {
                entries.Add(
                    new ExportEntry(
                        1,
                        field.Label,
                        FormatScalar(value, field.Type, field.SemanticRole)
                    )
                );
            }
        }

        var hasExtra = false;
        foreach (var prop in root.EnumerateObject())
        {
            if (emitted.Contains(prop.Name))
            {
                continue;
            }

            if (!hasExtra)
            {
                entries.Add(new ExportEntry(0, "Thông tin bổ sung", null));
                hasExtra = true;
            }

            WalkElement(prop.Value, prop.Name, entries, depth: 1);
        }
    }

    private static void WalkElement(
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

    private static List<string> ParseCitations(string? citationsJson)
    {
        var result = new List<string>();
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
                    result.Add(string.Join(" — ", parts));
                }
            }
        }
        catch (JsonException)
        {
            // Ignore malformed optional citation metadata during export
        }

        return result;
    }

    private static byte[] RenderPdf(ExportModel model)
    {
        return PdfDocument
            .Create(container =>
            {
                container.Page(page =>
                {
                    page.Size(PageSizes.A4);
                    page.Margin(36);
                    page.DefaultTextStyle(style => style.FontSize(10));

                    page.Header()
                        .Column(col =>
                        {
                            col.Item().Text(model.Title).FontSize(16).Bold();
                            col.Item()
                                .Text($"Period: {model.Period}  |  Version: {model.VersionLabel}")
                                .FontSize(9)
                                .FontColor(Colors.Grey.Darken1);
                            if (!string.IsNullOrWhiteSpace(model.Assessment))
                            {
                                col.Item()
                                    .Text($"Assessment: {model.Assessment}")
                                    .FontSize(9)
                                    .FontColor(Colors.Grey.Darken1);
                            }

                            col.Item()
                                .PaddingTop(6)
                                .LineHorizontal(1)
                                .LineColor(Colors.Grey.Lighten2);
                        });

                    page.Content()
                        .PaddingVertical(10)
                        .Column(col =>
                        {
                            col.Spacing(4);
                            foreach (var entry in model.Entries)
                            {
                                var indent = Math.Min(entry.Depth, 4) * 10;
                                if (entry.Value is null && entry.Label is not null)
                                {
                                    col.Item()
                                        .PaddingLeft(indent)
                                        .PaddingTop(4)
                                        .Text(entry.Label)
                                        .Bold()
                                        .FontSize(11);
                                }
                                else if (entry.Label is not null)
                                {
                                    col.Item()
                                        .PaddingLeft(indent)
                                        .Text(text =>
                                        {
                                            text.Span($"{entry.Label}: ").SemiBold();
                                            text.Span(entry.Value ?? string.Empty);
                                        });
                                }
                                else if (!string.IsNullOrWhiteSpace(entry.Value))
                                {
                                    col.Item().PaddingLeft(indent).Text(entry.Value);
                                }
                            }

                            if (model.Citations.Count > 0)
                            {
                                col.Item()
                                    .PaddingTop(10)
                                    .LineHorizontal(1)
                                    .LineColor(Colors.Grey.Lighten2);
                                col.Item()
                                    .PaddingTop(4)
                                    .Text("Legal Citations")
                                    .Bold()
                                    .FontSize(11);
                                foreach (var citation in model.Citations)
                                {
                                    col.Item().PaddingLeft(8).Text($"• {citation}").FontSize(9);
                                }
                            }
                        });

                    page.Footer()
                        .AlignCenter()
                        .Text(text =>
                        {
                            text.DefaultTextStyle(s => s.FontSize(8).FontColor(Colors.Grey.Medium));
                            text.Span(
                                $"Hash: {model.ContentHash}  |  Generated {model.CreatedAt}  |  Page "
                            );
                            text.CurrentPageNumber();
                            text.Span(" / ");
                            text.TotalPages();
                        });
                });
            })
            .GeneratePdf();
    }

    private static byte[] RenderDocx(ExportModel model)
    {
        using var stream = new MemoryStream();
        using (
            var wordDoc = WordprocessingDocument.Create(
                stream,
                WordprocessingDocumentType.Document,
                autoSave: true
            )
        )
        {
            var mainPart = wordDoc.AddMainDocumentPart();
            var body = new WordBody();
            mainPart.Document = new WordDocument(body);

            body.Append(CreateParagraph(model.Title, bold: true, fontSizeHalfPoints: "32"));
            body.Append(
                CreateParagraph(
                    $"Period: {model.Period} | Version: {model.VersionLabel}",
                    bold: false,
                    fontSizeHalfPoints: "18"
                )
            );
            if (!string.IsNullOrWhiteSpace(model.Assessment))
            {
                body.Append(
                    CreateParagraph(
                        $"Assessment: {model.Assessment}",
                        bold: false,
                        fontSizeHalfPoints: "18"
                    )
                );
            }

            foreach (var entry in model.Entries)
            {
                var prefix = new string(' ', Math.Min(entry.Depth, 4) * 2);
                if (entry.Value is null && entry.Label is not null)
                {
                    body.Append(
                        CreateParagraph(
                            $"{prefix}{entry.Label}",
                            bold: true,
                            fontSizeHalfPoints: "22"
                        )
                    );
                }
                else if (entry.Label is not null)
                {
                    body.Append(
                        CreateKeyValueParagraph(
                            $"{prefix}{entry.Label}: ",
                            entry.Value ?? string.Empty
                        )
                    );
                }
                else if (!string.IsNullOrWhiteSpace(entry.Value))
                {
                    body.Append(
                        CreateParagraph(
                            $"{prefix}{entry.Value}",
                            bold: false,
                            fontSizeHalfPoints: "20"
                        )
                    );
                }
            }

            if (model.Citations.Count > 0)
            {
                body.Append(
                    CreateParagraph("Legal Citations", bold: true, fontSizeHalfPoints: "22")
                );
                foreach (var citation in model.Citations)
                {
                    body.Append(
                        CreateParagraph($"• {citation}", bold: false, fontSizeHalfPoints: "18")
                    );
                }
            }

            body.Append(
                CreateParagraph(
                    $"Content Hash: {model.ContentHash} | Created: {model.CreatedAt}",
                    bold: false,
                    fontSizeHalfPoints: "16"
                )
            );
            mainPart.Document.Save();
        }

        return stream.ToArray();
    }

    private static Paragraph CreateParagraph(string text, bool bold, string fontSizeHalfPoints)
    {
        var runProps = new RunProperties(new FontSize { Val = fontSizeHalfPoints });
        if (bold)
        {
            runProps.Append(new Bold());
        }

        var run = new Run(runProps, new Text(text) { Space = SpaceProcessingModeValues.Preserve });
        return new Paragraph(run);
    }

    private static Paragraph CreateKeyValueParagraph(string keyPrefix, string value)
    {
        var keyRun = new Run(
            new RunProperties(new Bold(), new FontSize { Val = "20" }),
            new Text(keyPrefix) { Space = SpaceProcessingModeValues.Preserve }
        );
        var valueRun = new Run(
            new RunProperties(new FontSize { Val = "20" }),
            new Text(value) { Space = SpaceProcessingModeValues.Preserve }
        );
        return new Paragraph(keyRun, valueRun);
    }

    private static string FormatLabel(string raw) => raw.Replace('_', ' ').Trim();

    private static string FormatScalar(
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

    private static string? ReadString(JsonElement element, string property)
    {
        if (
            element.TryGetProperty(property, out var value)
            && value.ValueKind == JsonValueKind.String
        )
        {
            return value.GetString();
        }

        return null;
    }

    private sealed record SchemaFieldMeta(
        string Id,
        string Label,
        string? Group,
        string Type,
        string? SemanticRole
    );

    private sealed record ExportEntry(int Depth, string? Label, string? Value);

    private sealed record ExportModel(
        string Title,
        string Period,
        string VersionLabel,
        string? Assessment,
        string ContentHash,
        string CreatedAt,
        IReadOnlyList<ExportEntry> Entries,
        IReadOnlyList<string> Citations
    );
}
