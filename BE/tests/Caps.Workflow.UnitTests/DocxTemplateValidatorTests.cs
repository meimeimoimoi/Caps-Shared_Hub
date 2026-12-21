using System.IO.Compression;
using System.Text;
using Caps.Workflow.Infrastructure.Documents;

namespace Caps.Workflow.UnitTests;

public sealed class DocxTemplateValidatorTests
{
    private const string Word = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    private const string Rels = "http://schemas.openxmlformats.org/package/2006/relationships";
    private const string Office =
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";

    internal static byte[] Rewrite(byte[] source, Action<Dictionary<string, byte[]>> mutate)
    {
        using var input = new MemoryStream(source);
        using var zip = new ZipArchive(input, ZipArchiveMode.Read);
        var parts = zip.Entries.ToDictionary(
            e => e.FullName,
            e =>
            {
                using var read = e.Open();
                using var copy = new MemoryStream();
                read.CopyTo(copy);
                return copy.ToArray();
            }
        );
        mutate(parts);
        using var output = new MemoryStream();
        using (var package = new ZipArchive(output, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var (name, bytes) in parts)
            {
                using var part = package.CreateEntry(name).Open();
                part.Write(bytes);
            }
        }
        return output.ToArray();
    }

    internal static byte[] WithBody(string body) =>
        Rewrite(
            DocumentExportTests.CreateSampleTemplateDocx(),
            parts =>
                parts["word/document.xml"] = Encoding.UTF8.GetBytes(
                    $"<w:document xmlns:w=\"{Word}\" xmlns:r=\"{Office.TrimEnd('/')}\"><w:body>{body}</w:body></w:document>"
                )
        );

    internal static byte[] WithRelationship(
        string kind,
        string target,
        string? mode = "External"
    ) =>
        Rewrite(
            WithBody(
                "<w:p><w:hyperlink r:id=\"link\"><w:r><w:t>Dummy source</w:t></w:r></w:hyperlink></w:p>"
            ),
            parts =>
                parts["word/_rels/document.xml.rels"] = Encoding.UTF8.GetBytes(
                    $"<Relationships xmlns=\"{Rels}\"><Relationship Id=\"link\" Type=\"{Office}{kind}\" Target=\"{target}\""
                        + (mode is null ? "" : $" TargetMode=\"{mode}\"")
                        + "/></Relationships>"
                )
        );

    [Fact]
    public void Existing_template_and_trusted_generated_docx_pass()
    {
        DocxTemplateValidator.Validate(DocumentExportTests.CreateSampleTemplateDocx());
        var request = new DocumentExportRequest(
            "Dummy",
            default,
            default,
            1,
            "AI_DRAFT",
            "{}",
            "dummy",
            DateTimeOffset.UnixEpoch,
            null,
            null,
            "docx",
            null,
            null,
            null
        );
        DocxTemplateValidator.Validate(request.Render());
    }

    [Theory]
    [InlineData("word/vbaProject.bin")]
    [InlineData("word/activeX/activeX1.xml")]
    [InlineData("word/embeddings/object.bin")]
    [InlineData("word/afchunk.htm")]
    [InlineData("word/media/logo.svg")]
    [InlineData("customXml/item1.xml")]
    [InlineData("word/../document.xml")]
    [InlineData("/word/extra.xml")]
    [InlineData("word/%64ocument.xml")]
    [InlineData("word\\extra.xml")]
    [InlineData("WORD/document.xml")]
    public void Hidden_unsupported_or_ambiguous_parts_are_rejected(string name)
    {
        var data = Rewrite(
            DocumentExportTests.CreateSampleTemplateDocx(),
            p => p[name] = "dummy"u8.ToArray()
        );
        Assert.Throws<TemplatePackageException>(() => DocxTemplateValidator.Validate(data));
    }

    [Fact]
    public void Macro_content_type_cannot_hide_behind_docx_name()
    {
        var data = Rewrite(
            DocumentExportTests.CreateSampleTemplateDocx(),
            p =>
                p["[Content_Types].xml"] = Encoding.UTF8.GetBytes(
                    Encoding
                        .UTF8.GetString(p["[Content_Types].xml"])
                        .Replace(
                            "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml",
                            "application/vnd.ms-word.document.macroEnabled.main+xml",
                            StringComparison.Ordinal
                        )
                )
        );
        Assert.Throws<TemplatePackageException>(() => DocxTemplateValidator.Validate(data));
    }

    [Fact]
    public void Xml_root_must_match_the_part_type()
    {
        var bytes = Rewrite(
            DocumentExportTests.CreateSampleTemplateDocx(),
            p =>
                p["word/document.xml"] = Encoding.UTF8.GetBytes($"<w:settings xmlns:w=\"{Word}\"/>")
        );
        Assert.Throws<TemplatePackageException>(() => DocxTemplateValidator.Validate(bytes));
    }

    [Theory]
    [InlineData("<w:altChunk r:id=\"hidden\"/>")]
    [InlineData("<w:object/>")]
    [InlineData("<w:mailMerge><w:connectString w:val=\"dummy\"/></w:mailMerge>")]
    [InlineData("<w:attachedSchema w:val=\"https://example.invalid/schema\"/>")]
    [InlineData("<w:saveThroughXslt/>")]
    [InlineData("<w:p action=\"dummy\"/>")]
    [InlineData("<w:control/>")]
    [InlineData("<w:attachedTemplate r:id=\"hidden\"/>")]
    [InlineData("<w:sdt><w:sdtPr><w:dataBinding/></w:sdtPr></w:sdt>")]
    [InlineData("<w:fldSimple w:instr=\"DDEAUTO dummy\"/>")]
    [InlineData("<w:fldSimple w:instr=\"INCLUDEPICTURE https://example.invalid/image.png\"/>")]
    [InlineData("<w:fldSimple w:instr=\"INCLUDETEXT dummy\"/>")]
    [InlineData("<w:fldSimple w:instr=\"LINK dummy\"/>")]
    [InlineData(
        "<v:shape xmlns:v=\"urn:schemas-microsoft-com:vml\"><v:imagedata src=\"https://example.invalid/logo\"/></v:shape>"
    )]
    [InlineData("<svg:svg xmlns:svg=\"http://www.w3.org/2000/svg\"/>")]
    [InlineData("<w:p xml:base=\"https://example.invalid/\"/>")]
    [InlineData("<?xml-stylesheet href=\"https://example.invalid/style\"?>")]
    [InlineData("<w:p>")]
    public void Unsafe_xml_and_fields_are_rejected(string body)
    {
        Assert.Throws<TemplatePackageException>(() =>
            DocxTemplateValidator.Validate(WithBody(body))
        );
    }

    [Fact]
    public void Dtd_entities_are_rejected_without_resolution()
    {
        var bytes = Rewrite(
            WithBody("<w:p/>"),
            p =>
                p["word/document.xml"] = Encoding.UTF8.GetBytes(
                    $"<!DOCTYPE document [<!ENTITY x SYSTEM 'https://example.invalid/dummy'>]><w:document xmlns:w=\"{Word}\"><w:body><w:p>&x;</w:p></w:body></w:document>"
                )
        );
        Assert.Throws<TemplatePackageException>(() => DocxTemplateValidator.Validate(bytes));
    }

    [Fact]
    public void Split_complex_instruction_is_checked_as_one_field()
    {
        var body =
            "<w:p><w:r><w:fldChar w:fldCharType=\"begin\"/></w:r>"
            + "<w:r><w:instrText>DD</w:instrText></w:r><w:r><w:instrText>EAUTO dummy</w:instrText></w:r>"
            + "<w:r><w:fldChar w:fldCharType=\"end\"/></w:r></w:p>";
        Assert.Throws<TemplatePackageException>(() =>
            DocxTemplateValidator.Validate(WithBody(body))
        );
    }

    [Theory]
    [InlineData("<w:p><w:fldSimple w:instr=\"PAGE\"/></w:p>")]
    [InlineData("<w:p><w:r><w:t>Dummy &amp; Company &amp; Partners &lt; 100</w:t></w:r></w:p>")]
    [InlineData("<w:p><w:fldSimple w:instr=\"NUMPAGES \\* MERGEFORMAT\"/></w:p>")]
    [InlineData(
        "<w:p><w:r><w:fldChar w:fldCharType=\"begin\"/><w:instrText>NUM</w:instrText></w:r><w:r><w:instrText>PAGES</w:instrText><w:fldChar w:fldCharType=\"separate\"/><w:t>1</w:t><w:fldChar w:fldCharType=\"end\"/></w:r></w:p>"
    )]
    public void Presentation_fields_remain_supported(string body) =>
        DocxTemplateValidator.Validate(WithBody(body));

    [Theory]
    [InlineData("https://example.invalid/legal")]
    [InlineData("http://example.invalid/legal#article")]
    public void Explicit_http_hyperlinks_remain_supported_without_fetching(string target) =>
        DocxTemplateValidator.Validate(WithRelationship("hyperlink", target));

    [Theory]
    [InlineData("hyperlink", "file:///dummy/record")]
    [InlineData("hyperlink", "javascript:dummy")]
    [InlineData("hyperlink", "https://dummy:dummy@example.invalid/")]
    [InlineData("hyperlink", "\\\\dummy\\share")]
    [InlineData("image", "https://example.invalid/image.png")]
    [InlineData("attachedTemplate", "https://example.invalid/template.docx")]
    public void External_resources_and_non_web_hyperlinks_are_rejected(
        string kind,
        string target
    ) =>
        Assert.Throws<TemplatePackageException>(() =>
            DocxTemplateValidator.Validate(WithRelationship(kind, target))
        );

    [Theory]
    [InlineData("missing.xml")]
    [InlineData("../../outside.xml")]
    [InlineData("%64ocument.xml")]
    [InlineData("//word/document.xml")]
    public void Invalid_internal_targets_are_rejected(string target) =>
        Assert.Throws<TemplatePackageException>(() =>
            DocxTemplateValidator.Validate(WithRelationship("hyperlink", target, null))
        );

    [Fact]
    public void All_package_budgets_reject_small_fixtures_when_limit_is_lowered()
    {
        var bytes = DocumentExportTests.CreateSampleTemplateDocx();
        foreach (
            var limits in new[]
            {
                new DocxTemplateLimits(ArchiveBytes: 10),
                new DocxTemplateLimits(Entries: 1),
                new DocxTemplateLimits(XmlBytes: 10),
                new DocxTemplateLimits(TotalXmlBytes: 10),
                new DocxTemplateLimits(TotalBytes: 10),
                new DocxTemplateLimits(Depth: 1),
                new DocxTemplateLimits(Elements: 1),
            }
        )
        {
            Assert.Throws<TemplatePackageException>(() =>
                DocxTemplateValidator.Validate(bytes, limits)
            );
        }
    }

    [Fact]
    public void Image_header_counts_pixels_without_decoder()
    {
        using var stream = new MemoryStream(
            new byte[]
            {
                137,
                80,
                78,
                71,
                13,
                10,
                26,
                10,
                0,
                0,
                0,
                13,
                73,
                72,
                68,
                82,
                0,
                0,
                78,
                32,
                0,
                0,
                78,
                32,
            }
        );
        Assert.Equal(400_000_000, TemplateImageHeader.Pixels(stream, "image/png"));
        Assert.Throws<TemplatePackageException>(() =>
            TemplateImageHeader.Pixels(new MemoryStream(new byte[24]), "image/png")
        );
    }

    private static byte[] WithImages(byte[] image, int count) =>
        Rewrite(
            WithBody("<w:p/>"),
            parts =>
            {
                parts["[Content_Types].xml"] = Encoding.UTF8.GetBytes(
                    Encoding
                        .UTF8.GetString(parts["[Content_Types].xml"])
                        .Replace(
                            "</Types>",
                            "<Default Extension=\"png\" ContentType=\"image/png\"/></Types>",
                            StringComparison.Ordinal
                        )
                );
                for (var i = 0; i < count; i++)
                    parts[$"word/media/image{i}.png"] = image;
            }
        );

    [Fact]
    public void Per_image_and_total_pixels_are_checked_even_for_unreferenced_parts()
    {
        var image = Convert.FromBase64String(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jfWQAAAAASUVORK5CYII="
        );
        DocxTemplateValidator.Validate(WithImages(image, 1));
        Assert.Throws<TemplatePackageException>(() =>
            DocxTemplateValidator.Validate(
                WithImages(image, 1),
                new DocxTemplateLimits(ImagePixels: 0)
            )
        );
        Assert.Throws<TemplatePackageException>(() =>
            DocxTemplateValidator.Validate(
                WithImages(image, 2),
                new DocxTemplateLimits(TotalImagePixels: 1)
            )
        );
        var huge = image.ToArray();
        System.Buffers.Binary.BinaryPrimitives.WriteUInt32BigEndian(huge.AsSpan(16, 4), 20000);
        System.Buffers.Binary.BinaryPrimitives.WriteUInt32BigEndian(huge.AsSpan(20, 4), 20000);
        Assert.Throws<TemplatePackageException>(() =>
            DocxTemplateValidator.Validate(WithImages(huge, 1))
        );
    }

    internal static byte[] HeaderFooterTemplate() =>
        Rewrite(
            WithBody(
                "<w:p><w:r><w:t>Dummy body</w:t></w:r></w:p><w:sectPr><w:headerReference w:type=\"default\" r:id=\"header\"/><w:footerReference w:type=\"default\" r:id=\"footer\"/></w:sectPr>"
            ),
            parts =>
            {
                parts["word/header1.xml"] = Encoding.UTF8.GetBytes(
                    $"<w:hdr xmlns:w=\"{Word}\"><w:p><w:r><w:t>Dummy header</w:t></w:r></w:p></w:hdr>"
                );
                parts["word/footer1.xml"] = Encoding.UTF8.GetBytes(
                    $"<w:ftr xmlns:w=\"{Word}\"><w:p><w:fldSimple w:instr=\"PAGE\"/></w:p></w:ftr>"
                );
                parts["[Content_Types].xml"] = Encoding.UTF8.GetBytes(
                    Encoding
                        .UTF8.GetString(parts["[Content_Types].xml"])
                        .Replace(
                            "</Types>",
                            "<Override PartName=\"/word/header1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml\"/>"
                                + "<Override PartName=\"/word/footer1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml\"/></Types>",
                            StringComparison.Ordinal
                        )
                );
                parts["word/_rels/document.xml.rels"] = Encoding.UTF8.GetBytes(
                    $"<Relationships xmlns=\"{Rels}\"><Relationship Id=\"header\" Type=\"{Office}header\" Target=\"header1.xml\"/><Relationship Id=\"footer\" Type=\"{Office}footer\" Target=\"footer1.xml\"/></Relationships>"
                );
            }
        );

    [Fact]
    public void Header_footer_and_page_fields_survive_filling()
    {
        var request = new DocumentExportRequest(
            "Dummy",
            default,
            default,
            1,
            "AI_DRAFT",
            "{}",
            "dummy",
            DateTimeOffset.UnixEpoch,
            null,
            null,
            "docx",
            null,
            HeaderFooterTemplate(),
            null
        );
        var result = request.Render();
        DocxTemplateValidator.Validate(result);
        using var zip = new ZipArchive(new MemoryStream(result), ZipArchiveMode.Read);
        using var header = new StreamReader(zip.GetEntry("word/header1.xml")!.Open());
        using var footer = new StreamReader(zip.GetEntry("word/footer1.xml")!.Open());
        Assert.Contains("Dummy header", header.ReadToEnd());
        Assert.Contains("PAGE", footer.ReadToEnd());
    }

    [Fact]
    public void Output_is_rechecked_after_filling_before_it_can_be_returned()
    {
        var data = WithBody(
            "<w:p><w:r><w:t>" + new string('x', (2 * 1024 * 1024) - 512) + "</w:t></w:r></w:p>"
        );
        DocxTemplateValidator.Validate(data);
        var request = new DocumentExportRequest(
            "Dummy",
            default,
            default,
            1,
            "AI_DRAFT",
            "{\"note\":\"" + new string('y', 2048) + "\"}",
            "dummy",
            DateTimeOffset.UnixEpoch,
            null,
            null,
            "docx",
            null,
            data,
            null
        );
        Assert.Throws<TemplatePackageException>(() => request.Render());
    }

    [Fact]
    public void Bounded_part_stops_at_limit_plus_one_before_exposing_bytes()
    {
        var exposed = 0;
        using var stream = new TemplatePartStream(
            new MemoryStream(new byte[100]),
            4,
            count => exposed += count
        );
        Assert.Throws<TemplatePackageException>(() => stream.Read(new byte[100]));
        Assert.Equal(5, stream.BytesRead);
        Assert.Equal(0, exposed);
    }

    [Fact]
    public void Unsafe_template_reaches_neither_filler_nor_fallback()
    {
        var request = new DocumentExportRequest(
            "Dummy",
            default,
            default,
            1,
            "AI_DRAFT",
            "{}",
            "dummy",
            DateTimeOffset.UnixEpoch,
            null,
            null,
            "pdf",
            null,
            WithBody("<w:altChunk/>"),
            null
        );
        Assert.Throws<TemplatePackageException>(() => request.Render());
    }
}
