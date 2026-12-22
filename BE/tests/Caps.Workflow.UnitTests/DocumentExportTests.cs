using System.IO.Compression;
using System.Text;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.Features.Documents;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Documents;

namespace Caps.Workflow.UnitTests;

public sealed class DocumentExportTests
{
    private static readonly Guid OwnerId = Guid.NewGuid();
    private static readonly DateTimeOffset Now = new(2026, 11, 15, 10, 0, 0, TimeSpan.Zero);

    [Theory]
    [InlineData("missing-version", "WORKFLOW_EXPORT_UNAVAILABLE")]
    [InlineData("missing-repository", "WORKFLOW_EXPORT_UNAVAILABLE")]
    [InlineData("missing-object", "WORKFLOW_EXPORT_UNAVAILABLE")]
    [InlineData("empty", "WORKFLOW_TEMPLATE_UNSAFE")]
    [InlineData("oversize", "WORKFLOW_TEMPLATE_UNSAFE")]
    public async Task Required_pinned_template_failures_never_fall_back(
        string scenario,
        string code
    )
    {
        var store = new Store();
        var (doc, version) = store.SeedDraft(OwnerId, "Dummy", "AI_DRAFT");
        var template = Template.Create("DUMMY", "Dummy", null, Now);
        var pinned = TemplateVersion.SaveDraft(
            template,
            null,
            """[{"id":"dummy","type":"text"}]""",
            OwnerId,
            Now,
            2026
        );
        var bytes = CreateSampleTemplateDocx();
        pinned.AttachFile(bytes);
        pinned.Publish(null);
        version.TemplateVersionId = pinned.Id;
        store.PinnedTemplate = scenario == "missing-version" ? null : pinned;
        if (scenario == "empty")
            store.Files[pinned.FileKey!] = [];
        await using var oversized = new SyntheticTemplateStream((50 * 1024 * 1024) + 65536);
        if (scenario == "oversize")
            store.OpenStream = _ => oversized;
        var exporter = new RecordingExporter();
        var handler = new OpenDocumentVersionFile.OpenDocumentVersionFileHandler(
            store,
            store,
            store,
            exporter,
            scenario == "missing-repository" ? null : store
        );
        var error = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(new(doc.Id, version.Id, OwnerId, "docx"), default)
        );
        Assert.Equal(code, error.Code);
        Assert.Null(exporter.LastFormat);
        if (scenario == "oversize")
            Assert.Equal((50 * 1024 * 1024) + 1, oversized.BytesRead);
    }

    [Fact]
    public async Task Pinned_template_cancellation_propagates_without_export()
    {
        var store = new Store();
        var (doc, version) = store.SeedDraft(OwnerId, "Dummy", "AI_DRAFT");
        var template = Template.Create("DUMMY", "Dummy", null, Now);
        var pinned = TemplateVersion.SaveDraft(
            template,
            null,
            """[{"id":"dummy","type":"text"}]""",
            OwnerId,
            Now,
            2026
        );
        pinned.AttachFile(CreateSampleTemplateDocx());
        version.TemplateVersionId = pinned.Id;
        store.PinnedTemplate = pinned;
        using var cancel = new CancellationTokenSource();
        store.OpenStream = _ =>
        {
            cancel.Cancel();
            throw new OperationCanceledException(cancel.Token);
        };
        var exporter = new RecordingExporter();
        var handler = new OpenDocumentVersionFile.OpenDocumentVersionFileHandler(
            store,
            store,
            store,
            exporter,
            store
        );
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            handler.HandleAsync(new(doc.Id, version.Id, OwnerId, "docx"), cancel.Token)
        );
        Assert.Null(exporter.LastFormat);
    }

    private sealed class SyntheticTemplateStream(int length) : MemoryStream
    {
        public int BytesRead { get; private set; }

        public override ValueTask<int> ReadAsync(
            Memory<byte> buffer,
            CancellationToken cancellationToken = default
        )
        {
            cancellationToken.ThrowIfCancellationRequested();
            var count = Math.Min(buffer.Length, length - BytesRead);
            buffer.Span[..count].Clear();
            BytesRead += count;
            return ValueTask.FromResult(count);
        }
    }

    [Fact]
    public async Task Valid_pinned_template_bytes_are_forwarded_unchanged()
    {
        var store = new Store();
        var (doc, version) = store.SeedDraft(OwnerId, "Dummy", "AI_DRAFT");
        var template = Template.Create("DUMMY", "Dummy", null, Now);
        var pinned = TemplateVersion.SaveDraft(
            template,
            null,
            """[{"id":"dummy","type":"text"}]""",
            OwnerId,
            Now,
            2026
        );
        var bytes = CreateSampleTemplateDocx();
        pinned.AttachFile(bytes);
        pinned.Publish(null);
        version.TemplateVersionId = pinned.Id;
        store.PinnedTemplate = pinned;
        store.Files[pinned.FileKey!] = bytes;
        var exporter = new RecordingExporter();
        var handler = new OpenDocumentVersionFile.OpenDocumentVersionFileHandler(
            store,
            store,
            store,
            exporter,
            store
        );
        await handler.HandleAsync(new(doc.Id, version.Id, OwnerId, "docx"), default);
        Assert.Equal(bytes, exporter.LastTemplate);
    }

    [Fact]
    public void Worker_request_preserves_stored_file_draft_semantics_without_storage_url()
    {
        var request = new DocumentExportRequest(
            "Dummy",
            default,
            default,
            1,
            DocumentVersion.ExpertReviewed,
            """{"document":{"value":"dummy"}}""",
            "dummy-hash",
            Now,
            null,
            null,
            "docx",
            null,
            null,
            null,
            HasStoredFile: true
        );
        Assert.Null(request.CreateVersion().DraftContent());
        Assert.Equal(
            """{"value":"dummy"}""",
            (request with { HasStoredFile = false }).CreateVersion().DraftContent()
        );
    }

    [Fact]
    public async Task Download_descriptor_for_ai_draft_uses_file_endpoint_and_requested_format()
    {
        var store = new Store();
        var (doc, version) = store.SeedDraft(OwnerId, "To khai thue TNDN", "AI_DRAFT");
        var handler = new DownloadDocumentVersion.DownloadDocumentVersionHandler(
            store,
            store,
            new FixedTimeProvider(Now)
        );

        var result = await handler.HandleAsync(new(doc.Id, version.Id, OwnerId, "DOCX"), default);

        Assert.Equal(
            $"/api/v1/documents/{doc.Id}/versions/{version.Id}/file?format=docx",
            result.DownloadUrl
        );
        Assert.Equal("To_khai_thue_TNDN_v1.docx", result.FileName);
        Assert.Equal("docx", result.Format);
        Assert.Equal(version.ContentHash, result.ContentHash);
        Assert.Equal(Now.AddHours(2), result.ExpiresAt);
    }

    [Theory]
    [InlineData(Document.InReview, false)]
    [InlineData(Document.Verified, true)]
    public async Task The_expert_revision_downloads_only_once_the_case_is_accepted(
        string documentStatus,
        bool downloads
    )
    {
        var store = new Store();
        var (doc, version) = store.SeedDraft(
            OwnerId,
            "To khai thue TNDN",
            DocumentVersion.ExpertReviewed
        );
        doc.Status = documentStatus;
        var handler = new DownloadDocumentVersion.DownloadDocumentVersionHandler(
            store,
            store,
            new FixedTimeProvider(Now)
        );

        var error = await Record.ExceptionAsync(() =>
            handler.HandleAsync(new(doc.Id, version.Id, OwnerId, "pdf"), default)
        );

        if (downloads)
        {
            Assert.Null(error);
        }
        else
        {
            Assert.Equal("REVIEW_RESULT_NOT_ACCEPTED", Assert.IsType<AppException>(error).Code);
        }
    }

    [Fact]
    public async Task Download_descriptor_for_external_file_preserves_stored_filename_and_extension()
    {
        var store = new Store();
        var (doc, version) = store.SeedExternalFile(
            OwnerId,
            "uploads/2026/sample.pdf",
            """{"fileName":"original-contract.pdf","contentType":"application/pdf"}"""
        );
        var handler = new DownloadDocumentVersion.DownloadDocumentVersionHandler(
            store,
            store,
            new FixedTimeProvider(Now)
        );

        var result = await handler.HandleAsync(new(doc.Id, version.Id, OwnerId, "docx"), default);

        Assert.Equal($"/api/v1/documents/{doc.Id}/versions/{version.Id}/file", result.DownloadUrl);
        Assert.Equal("original-contract.pdf", result.FileName);
        Assert.Equal("pdf", result.Format);
    }

    [Fact]
    public async Task Open_file_for_external_version_streams_bytes_from_object_storage()
    {
        var store = new Store();
        var payload = Encoding.UTF8.GetBytes("%PDF-1.4 stored file");
        store.Files["uploads/doc-v1.pdf"] = payload;
        var (doc, version) = store.SeedExternalFile(
            OwnerId,
            "uploads/doc-v1.pdf",
            """{"fileName":"ho-so-khai-thue.pdf","contentType":"application/pdf"}"""
        );
        var exporter = new RecordingExporter();
        var handler = new OpenDocumentVersionFile.OpenDocumentVersionFileHandler(
            store,
            store,
            store,
            exporter
        );

        var file = await handler.HandleAsync(new(doc.Id, version.Id, OwnerId, null), default);

        Assert.Null(exporter.LastFormat);
        Assert.Equal("application/pdf", file.ContentType);
        Assert.Equal("ho-so-khai-thue.pdf", file.FileName);
        await using var copy = new MemoryStream();
        await file.Content.CopyToAsync(copy);
        Assert.Equal(payload, copy.ToArray());
    }

    [Fact]
    public async Task Open_file_for_ai_draft_exports_with_normalized_format_and_denies_other_users()
    {
        var store = new Store();
        var (doc, version) = store.SeedDraft(OwnerId, "Bao cao TNDN", "AI_DRAFT");
        var exporter = new RecordingExporter();
        var handler = new OpenDocumentVersionFile.OpenDocumentVersionFileHandler(
            store,
            store,
            store,
            exporter
        );

        var exported = await handler.HandleAsync(new(doc.Id, version.Id, OwnerId, "docx"), default);

        Assert.Equal("docx", exporter.LastFormat);
        Assert.Equal(
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            exported.ContentType
        );
        Assert.Equal("Bao_cao_TNDN_v1.docx", exported.FileName);

        var denied = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(new(doc.Id, version.Id, Guid.NewGuid(), "pdf"), default)
        );
        Assert.Equal(ErrorType.Forbidden, denied.Type);
    }

    [Theory]
    [InlineData("pdf")]
    [InlineData("docx")]
    public void Document_file_exporter_renders_valid_pdf_and_docx_with_vietnamese_content(
        string format
    )
    {
        var store = new Store();
        var (doc, version) = store.SeedDraft(
            OwnerId,
            "Giải trình Thuế TNDN - Điều 1",
            "AI_DRAFT",
            contentJson: """
            {
              "taxpayerName": "Công ty TNHH Thương mại Việt",
              "sections": [
                { "heading": "Căn cứ pháp lý", "detail": "Thông tư 78/2014/TT-BTC" }
              ]
            }
            """,
            citationsJson: """
            [
              {
                "documentNumber": "78/2014/TT-BTC",
                "title": "Hướng dẫn thuế TNDN",
                "article": "Điều 1",
                "effectiveFrom": "2014-08-02"
              }
            ]
            """
        );
        var bytes = DocumentExportProcessor.Export(doc, version, format);

        Assert.NotEmpty(bytes);
        if (format == "pdf")
        {
            Assert.Equal("%PDF-"u8.ToArray(), bytes[..5]);
            return;
        }

        using var ms = new MemoryStream(bytes);
        using var zip = new ZipArchive(ms, ZipArchiveMode.Read);
        var mainPart = zip.GetEntry("word/document.xml");
        Assert.NotNull(mainPart);
        using var reader = new StreamReader(mainPart.Open(), Encoding.UTF8);
        var xml = reader.ReadToEnd();
        Assert.Contains("Giải trình Thuế TNDN - Điều 1", xml);
        Assert.Contains("Công ty TNHH Thương mại Việt", xml);
        Assert.Contains("78/2014/TT-BTC", xml);
    }

    [Fact]
    public void Document_file_exporter_fills_sample_docx_template_and_appends_citations_on_separate_page()
    {
        var templateBytes = CreateSampleTemplateDocx();
        var fieldSchemaJson = """
            [
              {
                "id": "taxpayer_name",
                "label": "[06] Tên người nộp thuế",
                "type": "text",
                "anchor": { "block": 0, "find": "[06]" }
              },
              {
                "id": "first_filing",
                "label": "[02] Lần đầu",
                "type": "checkbox",
                "anchor": { "block": 1, "find": "[02]" }
              },
              {
                "id": "a1_profit",
                "label": "[A1] Tổng lợi nhuận kế toán trước thuế",
                "type": "money",
                "anchor": { "block": 2, "cell": [1, 2] }
              }
            ]
            """;

        var store = new Store();
        var (doc, version) = store.SeedDraft(
            OwnerId,
            "03.TNDN",
            "AI_DRAFT",
            contentJson: """
            {
              "noi_dung_giai_trinh": "Giải trình chi tiết chỉ tiêu quyết toán thuế TNDN.",
              "can_cu_phap_ly": "Thông tư 89/2026/TT-BTC và Luật Thuế TNDN 67/2025/QH15."
            }
            """,
            citationsJson: """
            [
              { "document_number": "89/2026/TT-BTC", "title": "Hướng dẫn Luật Quản lý thuế" },
              { "document_number": "89/2026/TT-BTC", "title": "Hướng dẫn Luật Quản lý thuế" },
              { "document_number": "67/2025/QH15", "title": "Luật Thuế thu nhập doanh nghiệp", "article": "Điều 11" }
            ]
            """
        );
        var snapshotJson = """
            {
              "taxpayer_name": "Công ty TNHH Minh An",
              "first_filing": "true",
              "a1_profit": "150000000"
            }
            """;

        var bytes = DocumentExportProcessor.Export(
            doc,
            version,
            "docx",
            templateFieldSchemaJson: fieldSchemaJson,
            templateDocxBytes: templateBytes,
            snapshotInputJson: snapshotJson
        );

        using var ms = new MemoryStream(bytes);
        using var zip = new ZipArchive(ms, ZipArchiveMode.Read);
        var mainPart = zip.GetEntry("word/document.xml");
        Assert.NotNull(mainPart);
        using var reader = new StreamReader(mainPart.Open(), Encoding.UTF8);
        var xml = reader.ReadToEnd();

        // Template layout and filled values preserved
        Assert.Contains("Công ty TNHH Minh An", xml);
        Assert.Contains("☒", xml);
        Assert.Contains("150.000.000", xml);
        Assert.Contains("<w:tbl>", xml);
        // Separate page break + narrative + deduplicated citations
        Assert.Contains("w:type=\"page\"", xml);
        Assert.Contains("PHỤ LỤC: NỘI DUNG GIẢI TRÌNH VÀ TRÍCH DẪN PHÁP LÝ", xml);
        Assert.Contains("Nội dung giải trình", xml);
        Assert.Contains("Giải trình chi tiết chỉ tiêu quyết toán thuế TNDN.", xml);
        Assert.Contains("67/2025/QH15", xml);
        var firstIdx = xml.IndexOf(
            "89/2026/TT-BTC — Hướng dẫn Luật Quản lý thuế",
            StringComparison.Ordinal
        );
        var lastIdx = xml.LastIndexOf(
            "89/2026/TT-BTC — Hướng dẫn Luật Quản lý thuế",
            StringComparison.Ordinal
        );
        Assert.True(
            firstIdx >= 0 && firstIdx == lastIdx,
            "Duplicate citations should be deduplicated."
        );
    }

    internal static byte[] CreateSampleTemplateDocx()
    {
        using var ms = new MemoryStream();
        using (
            var wordDoc = DocumentFormat.OpenXml.Packaging.WordprocessingDocument.Create(
                ms,
                DocumentFormat.OpenXml.WordprocessingDocumentType.Document,
                autoSave: true
            )
        )
        {
            var mainPart = wordDoc.AddMainDocumentPart();
            var body = new DocumentFormat.OpenXml.Wordprocessing.Body();
            mainPart.Document = new DocumentFormat.OpenXml.Wordprocessing.Document(body);

            body.Append(
                new DocumentFormat.OpenXml.Wordprocessing.Paragraph(
                    new DocumentFormat.OpenXml.Wordprocessing.Run(
                        new DocumentFormat.OpenXml.Wordprocessing.Text(
                            "[06] Tên người nộp thuế: ................"
                        )
                    )
                )
            );
            body.Append(
                new DocumentFormat.OpenXml.Wordprocessing.Paragraph(
                    new DocumentFormat.OpenXml.Wordprocessing.Run(
                        new DocumentFormat.OpenXml.Wordprocessing.Text("[02] Lần đầu ☐")
                    )
                )
            );

            var table = new DocumentFormat.OpenXml.Wordprocessing.Table(
                new DocumentFormat.OpenXml.Wordprocessing.TableRow(
                    new DocumentFormat.OpenXml.Wordprocessing.TableCell(
                        new DocumentFormat.OpenXml.Wordprocessing.Paragraph(
                            new DocumentFormat.OpenXml.Wordprocessing.Run(
                                new DocumentFormat.OpenXml.Wordprocessing.Text("Chỉ tiêu")
                            )
                        )
                    ),
                    new DocumentFormat.OpenXml.Wordprocessing.TableCell(
                        new DocumentFormat.OpenXml.Wordprocessing.Paragraph(
                            new DocumentFormat.OpenXml.Wordprocessing.Run(
                                new DocumentFormat.OpenXml.Wordprocessing.Text("Mã")
                            )
                        )
                    ),
                    new DocumentFormat.OpenXml.Wordprocessing.TableCell(
                        new DocumentFormat.OpenXml.Wordprocessing.Paragraph(
                            new DocumentFormat.OpenXml.Wordprocessing.Run(
                                new DocumentFormat.OpenXml.Wordprocessing.Text("Số tiền")
                            )
                        )
                    )
                ),
                new DocumentFormat.OpenXml.Wordprocessing.TableRow(
                    new DocumentFormat.OpenXml.Wordprocessing.TableCell(
                        new DocumentFormat.OpenXml.Wordprocessing.Paragraph(
                            new DocumentFormat.OpenXml.Wordprocessing.Run(
                                new DocumentFormat.OpenXml.Wordprocessing.Text(
                                    "Tổng lợi nhuận kế toán trước thuế"
                                )
                            )
                        )
                    ),
                    new DocumentFormat.OpenXml.Wordprocessing.TableCell(
                        new DocumentFormat.OpenXml.Wordprocessing.Paragraph(
                            new DocumentFormat.OpenXml.Wordprocessing.Run(
                                new DocumentFormat.OpenXml.Wordprocessing.Text("A1")
                            )
                        )
                    ),
                    new DocumentFormat.OpenXml.Wordprocessing.TableCell(
                        new DocumentFormat.OpenXml.Wordprocessing.Paragraph()
                    )
                )
            );
            body.Append(table);
            mainPart.Document.Save();
        }

        return ms.ToArray();
    }

    private sealed class RecordingExporter : IDocumentFileExporter
    {
        public string? LastFormat { get; private set; }
        public byte[]? LastTemplate { get; private set; }

        public byte[] Export(
            Document document,
            DocumentVersion version,
            string format,
            string? templateFieldSchemaJson = null,
            byte[]? templateDocxBytes = null,
            string? snapshotInputJson = null,
            CancellationToken ct = default
        )
        {
            LastFormat = format;
            LastTemplate = templateDocxBytes;
            return "stub-bytes"u8.ToArray();
        }
    }

    private sealed class FixedTimeProvider(DateTimeOffset utcNow) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => utcNow;
    }

    private sealed class Store
        : IDocumentRepository,
            IDocumentVersionRepository,
            IObjectStorage,
            ITemplateRepository
    {
        private readonly List<Document> documents = [];
        private readonly List<DocumentVersion> versions = [];
        public Dictionary<string, byte[]> Files { get; } = [];
        public TemplateVersion? PinnedTemplate { get; set; }
        public Func<string, Stream>? OpenStream { get; set; }

        public (Document Doc, DocumentVersion Version) SeedDraft(
            Guid ownerId,
            string title,
            string versionType,
            string contentJson = "{\"summary\":\"ok\"}",
            string? citationsJson = null
        )
        {
            var doc = new Document
            {
                Id = Guid.NewGuid(),
                OwnerUserId = ownerId,
                Source = "FREEFORM",
                Title = title,
                PeriodStart = new DateOnly(2026, 1, 1),
                PeriodEnd = new DateOnly(2026, 3, 31),
                Status = "DRAFT",
                Metadata = "{}",
                CreatedAt = Now,
                UpdatedAt = Now,
            };
            var version = new DocumentVersion
            {
                Id = Guid.NewGuid(),
                DocumentId = doc.Id,
                VersionNo = 1,
                VersionType = versionType,
                DraftAssessment = "AI_GENERATED_PENDING_REVIEW",
                Citations = citationsJson,
                Content = contentJson,
                ContentHash = "hash-v1",
                CreatedBy = ownerId,
                CreatedAt = Now,
            };
            documents.Add(doc);
            versions.Add(version);
            return (doc, version);
        }

        public (Document Doc, DocumentVersion Version) SeedExternalFile(
            Guid ownerId,
            string storageKey,
            string contentMetadataJson
        )
        {
            var doc = new Document
            {
                Id = Guid.NewGuid(),
                OwnerUserId = ownerId,
                Source = "FREEFORM",
                Title = "External upload",
                PeriodStart = new DateOnly(2026, 1, 1),
                PeriodEnd = new DateOnly(2026, 3, 31),
                Status = "DRAFT",
                Metadata = "{}",
                CreatedAt = Now,
                UpdatedAt = Now,
            };
            var version = new DocumentVersion
            {
                Id = Guid.NewGuid(),
                DocumentId = doc.Id,
                VersionNo = 1,
                VersionType = Document.ExternalFile,
                FileUrl = storageKey,
                Content = contentMetadataJson,
                ContentHash = "ext-hash",
                CreatedBy = ownerId,
                CreatedAt = Now,
            };
            documents.Add(doc);
            versions.Add(version);
            return (doc, version);
        }

        public Task<Document?> GetByIdAsync(Guid id, CancellationToken ct = default) =>
            Task.FromResult(documents.SingleOrDefault(d => d.Id == id));

        public Task<(IReadOnlyList<Document> Items, int TotalCount)> GetPageByUserIdAsync(
            Guid userId,
            string? status,
            int page,
            int pageSize,
            CancellationToken ct = default
        ) => throw new NotSupportedException();

        public Task<string?> GetTemplateFieldSchemaAsync(
            Guid templateVersionId,
            CancellationToken ct = default
        ) => throw new NotSupportedException();

        public Task AddAsync(Document document, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<bool> OwnsVersionAsync(
            Guid userId,
            Guid documentId,
            Guid versionId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        Task<DocumentVersion?> IDocumentVersionRepository.GetByIdAsync(
            Guid id,
            CancellationToken ct
        ) => Task.FromResult(versions.SingleOrDefault(v => v.Id == id));

        public Task<IReadOnlyList<DocumentVersion>> GetByDocumentIdAsync(
            Guid documentId,
            CancellationToken ct = default
        ) => throw new NotSupportedException();

        public Task<int> GetNextVersionNoAsync(Guid documentId, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task AddAsync(DocumentVersion version, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task PutAsync(
            string key,
            byte[] content,
            string contentType,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<Stream> OpenAsync(string key, CancellationToken ct) =>
            Task.FromResult(OpenStream?.Invoke(key) ?? new MemoryStream(Files[key]));

        public Task LockAsync(Guid id, CancellationToken ct) => Task.CompletedTask;

        public Task<TemplateVersion?> FindReleasedVersionAsync(
            Guid versionId,
            CancellationToken ct
        ) => Task.FromResult(PinnedTemplate?.Id == versionId ? PinnedTemplate : null);

        public Task<TemplateVersion?> FindPublishedAsync(Guid templateId, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<TemplateVersion?> FindLatestVersionAsync(
            Guid templateId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<TemplateVersion?> FindPublishedVersionAsync(
            Guid templateId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<TemplateVersion>> ListPublishedAsync(CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<Template?> FindByCodeAsync(string code, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<Template?> FindWithVersionsAsync(Guid templateId, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<Template>> ListWithVersionsAsync(CancellationToken ct) =>
            throw new NotSupportedException();

        public void Add(Template template) => throw new NotSupportedException();

        public void Add(TemplateVersion version) => throw new NotSupportedException();

        public Task DeleteQuietlyAsync(string key) => Task.CompletedTask;
    }
}
