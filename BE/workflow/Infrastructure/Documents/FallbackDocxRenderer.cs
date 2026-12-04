using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Wordprocessing;
using WordBody = DocumentFormat.OpenXml.Wordprocessing.Body;
using WordDocument = DocumentFormat.OpenXml.Wordprocessing.Document;

namespace Caps.Workflow.Infrastructure.Documents;

/// <summary>Renders a structured export model to a plain DOCX file when no sample DOCX template exists.</summary>
internal static class FallbackDocxRenderer
{
    public static byte[] Render(DocumentExportModel model)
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

            AppendEntries(body, model.Entries);

            if (model.ExtraEntries.Count > 0 || model.Citations.Count > 0)
            {
                if (model.Entries.Count > 0)
                {
                    body.Append(new Paragraph(new Run(new Break { Type = BreakValues.Page })));
                }

                body.Append(
                    CreateParagraph(
                        "PHỤ LỤC: NỘI DUNG GIẢI TRÌNH VÀ TRÍCH DẪN PHÁP LÝ",
                        bold: true,
                        fontSizeHalfPoints: "26"
                    )
                );
                AppendEntries(body, model.ExtraEntries);

                if (model.Citations.Count > 0)
                {
                    body.Append(
                        CreateParagraph("Trích dẫn pháp lý", bold: true, fontSizeHalfPoints: "22")
                    );
                    foreach (var citation in model.Citations)
                    {
                        body.Append(
                            CreateParagraph($"• {citation}", bold: false, fontSizeHalfPoints: "18")
                        );
                    }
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

    private static void AppendEntries(WordBody body, IReadOnlyList<ExportEntry> entries)
    {
        foreach (var entry in entries)
        {
            var prefix = new string(' ', Math.Min(entry.Depth, 4) * 2);
            if (entry.Value is null && entry.Label is not null)
            {
                body.Append(
                    CreateParagraph($"{prefix}{entry.Label}", bold: true, fontSizeHalfPoints: "22")
                );
            }
            else if (entry.Label is not null)
            {
                body.Append(
                    CreateKeyValueParagraph($"{prefix}{entry.Label}: ", entry.Value ?? string.Empty)
                );
            }
            else if (!string.IsNullOrWhiteSpace(entry.Value))
            {
                body.Append(
                    CreateParagraph($"{prefix}{entry.Value}", bold: false, fontSizeHalfPoints: "20")
                );
            }
        }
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
}
