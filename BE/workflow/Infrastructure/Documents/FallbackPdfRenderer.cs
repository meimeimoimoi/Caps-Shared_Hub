using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;
using PdfDocument = QuestPDF.Fluent.Document;

namespace Caps.Workflow.Infrastructure.Documents;

/// <summary>Renders a structured export model to PDF via QuestPDF when no sample DOCX conversion is available.</summary>
internal static class FallbackPdfRenderer
{
    static FallbackPdfRenderer()
    {
        QuestPDF.Settings.License = LicenseType.Community;
    }

    public static byte[] Render(DocumentExportModel model)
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
                            RenderEntries(col, model.Entries);

                            if (model.ExtraEntries.Count > 0 || model.Citations.Count > 0)
                            {
                                if (model.Entries.Count > 0)
                                {
                                    col.Item().PageBreak();
                                }

                                col.Item()
                                    .Text("PHỤ LỤC: NỘI DUNG GIẢI TRÌNH VÀ TRÍCH DẪN PHÁP LÝ")
                                    .Bold()
                                    .FontSize(12);
                                RenderEntries(col, model.ExtraEntries);

                                if (model.Citations.Count > 0)
                                {
                                    col.Item()
                                        .PaddingTop(8)
                                        .LineHorizontal(1)
                                        .LineColor(Colors.Grey.Lighten2);
                                    col.Item()
                                        .PaddingTop(4)
                                        .Text("Trích dẫn pháp lý")
                                        .Bold()
                                        .FontSize(11);
                                    foreach (var citation in model.Citations)
                                    {
                                        col.Item().PaddingLeft(8).Text($"• {citation}").FontSize(9);
                                    }
                                }
                            }
                        });

                    page.Footer()
                        .AlignCenter()
                        .Text(text =>
                        {
                            text.DefaultTextStyle(s => s.FontSize(8).FontColor(Colors.Grey.Medium));
                            text.CurrentPageNumber();
                            text.Span(" / ");
                            text.TotalPages();
                        });
                });
            })
            // The content hash lives in the PDF properties, not on the page
            .WithMetadata(
                new DocumentMetadata
                {
                    Title = model.Title,
                    Keywords = ExportFileMetadata.Keywords(model.ContentHash),
                }
            )
            .GeneratePdf();
    }

    private static void RenderEntries(ColumnDescriptor col, IReadOnlyList<ExportEntry> entries)
    {
        foreach (var entry in entries)
        {
            var indent = Math.Min(entry.Depth, 4) * 10;
            if (entry.Value is null && entry.Label is not null)
            {
                col.Item().PaddingLeft(indent).PaddingTop(4).Text(entry.Label).Bold().FontSize(11);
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
    }
}
