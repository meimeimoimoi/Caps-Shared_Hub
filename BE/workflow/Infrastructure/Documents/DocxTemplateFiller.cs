using System.Text;
using System.Text.RegularExpressions;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Wordprocessing;
using WordBody = DocumentFormat.OpenXml.Wordprocessing.Body;

namespace Caps.Workflow.Infrastructure.Documents;

/// <summary>
/// Fills anchored fields directly inside a sample Word (.docx) template so its original layout, tables,
/// borders, and fonts are preserved, then appends narrative entries and legal citations on a new page.
/// </summary>
internal static partial class DocxTemplateFiller
{
    public const string UncheckedBox = "☐";
    public const string CheckedBox = "☒";

    [GeneratedRegex(@"[.…]{2,}|…", RegexOptions.Compiled)]
    private static partial Regex DotRunRegex();

    [GeneratedRegex(@"\[\d+[a-z]?\]", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex NextCodeRegex();

    [GeneratedRegex(@"[☐□❏❐❑❒\uF06F-\uF072\uF0A8]", RegexOptions.Compiled)]
    private static partial Regex BoxCharRegex();

    public sealed record FieldAnchor(int Block, int[]? Cell, int? ParagraphIndex, string? Find);

    public sealed record AnchoredFill(
        FieldAnchor Anchor,
        IReadOnlyList<string> Parts,
        bool IsCheckbox
    );

    public sealed record AppendixEntry(int Depth, string? Label, string? Value);

    public sealed record AppendixData(
        string Title,
        string Period,
        string VersionLabel,
        string? Assessment,
        string ContentHash,
        string CreatedAt,
        IReadOnlyList<AppendixEntry> ExtraEntries,
        IReadOnlyList<string> Citations
    );

    public static byte[] FillAndAppendAppendix(
        byte[] templateDocxBytes,
        IReadOnlyList<AnchoredFill> fills,
        AppendixData appendix
    )
    {
        using var stream = new MemoryStream();
        stream.Write(templateDocxBytes, 0, templateDocxBytes.Length);
        stream.Position = 0;

        using (var wordDoc = WordprocessingDocument.Open(stream, isEditable: true))
        {
            var body = wordDoc.MainDocumentPart?.Document?.Body;
            if (body is null)
            {
                return templateDocxBytes;
            }

            var blocks = body.ChildElements.Where(e => e is Paragraph or Table).ToList();

            foreach (var fill in fills)
            {
                var paragraph = LocateParagraph(blocks, fill.Anchor);
                if (paragraph is null)
                {
                    continue;
                }

                ApplyFill(paragraph, fill);
            }

            AppendSeparateAppendixPage(body, appendix);
            wordDoc.MainDocumentPart?.Document?.Save();
        }

        return stream.ToArray();
    }

    private static Paragraph? LocateParagraph(List<OpenXmlElement> blocks, FieldAnchor anchor)
    {
        if (anchor.Block < 0 || anchor.Block >= blocks.Count)
        {
            return null;
        }

        var block = blocks[anchor.Block];
        if (anchor.Cell is null)
        {
            return block as Paragraph;
        }

        if (anchor.Cell.Length < 2 || block is not Table table)
        {
            return null;
        }

        var rows = table.Elements<TableRow>().ToList();
        var rowIndex = anchor.Cell[0];
        var colIndex = anchor.Cell[1];
        if (rowIndex < 0 || rowIndex >= rows.Count)
        {
            return null;
        }

        var cells = rows[rowIndex].Elements<TableCell>().ToList();
        if (colIndex < 0 || colIndex >= cells.Count)
        {
            return null;
        }

        var cell = cells[colIndex];
        var paragraphs = cell.Elements<Paragraph>().ToList();
        if (paragraphs.Count == 0)
        {
            var created = new Paragraph();
            cell.Append(created);
            return created;
        }

        var pIndex = anchor.ParagraphIndex ?? 0;
        return pIndex >= 0 && pIndex < paragraphs.Count ? paragraphs[pIndex] : paragraphs[0];
    }

    private static void ApplyFill(Paragraph paragraph, AnchoredFill fill)
    {
        var fullText = GetParagraphText(paragraph);
        if (fill.IsCheckbox)
        {
            var text = string.Join(string.Empty, fill.Parts);
            var (start, end) = BoxRange(fullText, fill.Anchor.Find ?? string.Empty);
            ReplaceRange(paragraph, fullText, start, end, text, isCheckbox: true);
            return;
        }

        var parts = fill.Parts;
        var ranges = FillRanges(fullText, fill.Anchor.Find ?? string.Empty, parts.Count);
        IReadOnlyList<string> values;
        if (ranges.Count < parts.Count)
        {
            ranges = ranges.Take(1).ToList();
            values = [string.Join("/", parts.Where(p => !string.IsNullOrWhiteSpace(p)))];
        }
        else
        {
            values = parts;
        }

        // Replace from the last blank backwards so earlier character offsets remain valid
        for (var i = ranges.Count - 1; i >= 0; i--)
        {
            var (start, end) = ranges[i];
            var value = i < values.Count ? values[i] : string.Empty;
            fullText = GetParagraphText(paragraph);
            ReplaceRange(paragraph, fullText, start, end, value, isCheckbox: false);
        }
    }

    private static string GetParagraphText(Paragraph paragraph)
    {
        var sb = new StringBuilder();
        foreach (var text in paragraph.Descendants<Text>())
        {
            sb.Append(text.Text);
        }

        return sb.ToString();
    }

    private static List<(int Start, int End)> FillRanges(string text, string find, int parts)
    {
        var at = string.IsNullOrEmpty(find)
            ? 0
            : text.IndexOf(find, StringComparison.OrdinalIgnoreCase);
        if (at < 0)
        {
            return [(text.Length, text.Length)];
        }

        if (find.StartsWith("{{", StringComparison.Ordinal))
        {
            return [(at, at + find.Length)];
        }

        var from = at + find.Length;
        var to = SegmentEnd(text, find, from);
        var slice = text[from..to];
        var runs = DotRunRegex()
            .Matches(slice)
            .Take(Math.Max(1, parts))
            .Select(m => (from + m.Index, from + m.Index + m.Length))
            .ToList();

        return runs.Count > 0 ? runs : [(to, to)];
    }

    private static (int Start, int End) BoxRange(string text, string find)
    {
        var at = string.IsNullOrEmpty(find)
            ? 0
            : text.IndexOf(find, StringComparison.OrdinalIgnoreCase);
        if (at < 0)
        {
            return (text.Length, text.Length);
        }

        var from = at + find.Length;
        var to = SegmentEnd(text, find, from);
        var match = BoxCharRegex().Match(text[from..to]);
        return match.Success ? (from + match.Index, from + match.Index + 1) : (to, to);
    }

    private static int SegmentEnd(string text, string find, int from)
    {
        if (!NextCodeRegex().IsMatch(find))
        {
            return text.Length;
        }

        var next = NextCodeRegex().Match(text, from);
        if (!next.Success)
        {
            return text.Length;
        }

        var segment = text[from..next.Index].TrimEnd();
        return from + segment.Length;
    }

    private static void ReplaceRange(
        Paragraph paragraph,
        string fullText,
        int start,
        int end,
        string replacement,
        bool isCheckbox
    )
    {
        var needsLeadingSpace =
            start > 0 && start <= fullText.Length && !char.IsWhiteSpace(fullText[start - 1]);
        var insertText = needsLeadingSpace ? $" {replacement}" : replacement;

        var textNodes = paragraph.Descendants<Text>().ToList();
        if (textNodes.Count == 0)
        {
            var run = CreateStyledRun(
                insertText,
                bold: false,
                fontSizeHalfPoints: "22",
                isCheckbox
            );
            paragraph.Append(run);
            return;
        }

        var pos = 0;
        var placed = false;
        foreach (var node in textNodes)
        {
            var data = node.Text;
            var len = data.Length;
            var s = start - pos;
            var e = end - pos;
            pos += len;

            if (!placed && s >= 0 && (s < len || (s == len && e <= len)))
            {
                var before = data[..s];
                var afterStart = Math.Min(e, len);
                var after = afterStart < len ? data[afterStart..] : string.Empty;
                node.Text = before + insertText + after;
                node.Space = SpaceProcessingModeValues.Preserve;
                if (isCheckbox && node.Parent is Run run)
                {
                    EnsureUnicodeBoxFont(run);
                }

                placed = true;
            }
            else if (placed && s < 0 && e > 0)
            {
                var cut = Math.Min(e, len);
                node.Text = cut < len ? data[cut..] : string.Empty;
                node.Space = SpaceProcessingModeValues.Preserve;
            }
        }

        if (!placed)
        {
            var run = CreateStyledRun(
                insertText,
                bold: false,
                fontSizeHalfPoints: "22",
                isCheckbox
            );
            paragraph.Append(run);
        }
    }

    private static void EnsureUnicodeBoxFont(Run run)
    {
        run.RunProperties ??= new RunProperties();
        run.RunProperties.RunFonts = new RunFonts
        {
            Ascii = "DejaVu Sans",
            HighAnsi = "DejaVu Sans",
            ComplexScript = "DejaVu Sans",
        };
    }

    private static void AppendSeparateAppendixPage(WordBody body, AppendixData appendix)
    {
        if (appendix.ExtraEntries.Count == 0 && appendix.Citations.Count == 0)
        {
            return;
        }

        var sectionProps = body.Elements<SectionProperties>().LastOrDefault();
        void AddElement(OpenXmlElement element)
        {
            if (sectionProps is not null)
            {
                body.InsertBefore(element, sectionProps);
            }
            else
            {
                body.Append(element);
            }
        }

        AddElement(new Paragraph(new Run(new Break { Type = BreakValues.Page })));
        AddElement(
            CreateStyledParagraph(
                "PHỤ LỤC: NỘI DUNG GIẢI TRÌNH VÀ TRÍCH DẪN PHÁP LÝ",
                bold: true,
                fontSizeHalfPoints: "28",
                spacingAfter: "120"
            )
        );
        AddElement(
            CreateStyledParagraph(
                $"{appendix.Title} | Kỳ tính thuế: {appendix.Period} | Phiên bản: {appendix.VersionLabel}",
                bold: false,
                fontSizeHalfPoints: "18",
                spacingAfter: "160",
                colorHex: "555555"
            )
        );

        foreach (var entry in appendix.ExtraEntries)
        {
            var indent = new string(' ', Math.Min(entry.Depth, 4) * 2);
            if (entry.Value is null && entry.Label is not null)
            {
                AddElement(
                    CreateStyledParagraph(
                        $"{indent}{entry.Label}",
                        bold: true,
                        fontSizeHalfPoints: "24",
                        spacingBefore: "160",
                        spacingAfter: "80"
                    )
                );
            }
            else if (entry.Label is not null)
            {
                AddElement(
                    CreateKeyValueParagraph($"{indent}{entry.Label}: ", entry.Value ?? string.Empty)
                );
            }
            else if (!string.IsNullOrWhiteSpace(entry.Value))
            {
                AddElement(
                    CreateStyledParagraph(
                        $"{indent}{entry.Value}",
                        bold: false,
                        fontSizeHalfPoints: "22",
                        spacingAfter: "80"
                    )
                );
            }
        }

        if (appendix.Citations.Count > 0)
        {
            AddElement(
                CreateStyledParagraph(
                    "Trích dẫn pháp lý",
                    bold: true,
                    fontSizeHalfPoints: "24",
                    spacingBefore: "200",
                    spacingAfter: "80"
                )
            );
            foreach (var citation in appendix.Citations)
            {
                AddElement(
                    CreateStyledParagraph(
                        $"• {citation}",
                        bold: false,
                        fontSizeHalfPoints: "20",
                        spacingAfter: "60"
                    )
                );
            }
        }

        AddElement(
            CreateStyledParagraph(
                $"Content Hash: {appendix.ContentHash} | Created: {appendix.CreatedAt}",
                bold: false,
                fontSizeHalfPoints: "16",
                spacingBefore: "240",
                colorHex: "666666"
            )
        );
    }

    private static Run CreateStyledRun(
        string text,
        bool bold,
        string fontSizeHalfPoints,
        bool isCheckbox = false,
        string? colorHex = null
    )
    {
        var fontName = isCheckbox ? "DejaVu Sans" : "Times New Roman";
        var runProps = new RunProperties(
            new RunFonts
            {
                Ascii = fontName,
                HighAnsi = fontName,
                ComplexScript = fontName,
            },
            new FontSize { Val = fontSizeHalfPoints }
        );
        if (bold)
        {
            runProps.Append(new Bold());
        }

        if (!string.IsNullOrWhiteSpace(colorHex))
        {
            runProps.Append(new Color { Val = colorHex });
        }

        return new Run(runProps, new Text(text) { Space = SpaceProcessingModeValues.Preserve });
    }

    private static Paragraph CreateStyledParagraph(
        string text,
        bool bold,
        string fontSizeHalfPoints,
        string? spacingBefore = null,
        string? spacingAfter = null,
        string? colorHex = null
    )
    {
        var pProps = new ParagraphProperties(
            new SpacingBetweenLines
            {
                Before = spacingBefore ?? "0",
                After = spacingAfter ?? "60",
                Line = "276",
                LineRule = LineSpacingRuleValues.Auto,
            }
        );
        return new Paragraph(
            pProps,
            CreateStyledRun(text, bold, fontSizeHalfPoints, colorHex: colorHex)
        );
    }

    private static Paragraph CreateKeyValueParagraph(string keyPrefix, string value)
    {
        var pProps = new ParagraphProperties(
            new SpacingBetweenLines
            {
                Before = "40",
                After = "100",
                Line = "276",
                LineRule = LineSpacingRuleValues.Auto,
            }
        );
        return new Paragraph(
            pProps,
            CreateStyledRun(keyPrefix, bold: true, fontSizeHalfPoints: "22"),
            CreateStyledRun(value, bold: false, fontSizeHalfPoints: "22")
        );
    }
}
