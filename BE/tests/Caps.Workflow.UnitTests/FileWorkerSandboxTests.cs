using System.IO.Compression;
using System.Text;
using System.Text.Json;
using Caps.Common.Domain;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Documents;

namespace Caps.Workflow.UnitTests;

[CollectionDefinition("FileWorkerSandbox", DisableParallelization = true)]
public sealed class FileWorkerSandboxCollection;

/// <summary>Disposable Docker integration tests, explicitly enabled after building fixture images.</summary>
public sealed class FileWorkerFactAttribute : FactAttribute
{
    public FileWorkerFactAttribute()
    {
        if (Environment.GetEnvironmentVariable("CAPS_RUN_FILE_SANDBOX_TESTS") != "1")
        {
            Skip =
                "Set CAPS_RUN_FILE_SANDBOX_TESTS=1 after building the local worker fixture images.";
        }
    }
}

[Collection("FileWorkerSandbox")]
public sealed class FileWorkerSandboxTests
{
    [FileWorkerFact]
    public async Task Real_inspection_covers_every_template_flow_and_owns_returned_bytes()
    {
        var inspector = new TemplateFileInspector();
        foreach (var flow in new[] { "upload", "publish", "activate", "public", "admin" })
        {
            var store = new TemplateFlowStore();
            if (flow == "public")
                store.Latest.Publish(null);
            await TemplateFileFlowTests.Run(flow, store, inspector);
            Assert.Equal(flow == "upload" ? 0 : 1, store.Opens);
        }
        var source = DocumentExportTests.CreateSampleTemplateDocx();
        var inspected = await inspector.InspectAsync(_ => Task.FromResult(source), default);
        Assert.Equal(source, inspected);
        Assert.NotSame(source, inspected);
        source.AsSpan().Clear();
        Assert.True(inspected.AsSpan().StartsWith("PK"u8));
    }

    [FileWorkerFact]
    public async Task Real_inspection_rejects_unsafe_files_in_every_template_flow()
    {
        var inspector = new TemplateFileInspector();
        var unsafeTemplate = DocxTemplateValidatorTests.WithBody("<w:altChunk/>");
        foreach (var flow in new[] { "upload", "publish", "activate", "public", "admin" })
        {
            var store = new TemplateFlowStore();
            if (flow == "public")
                store.Latest.Publish(null);
            var status = store.Latest.Status;
            var key = store.Latest.FileKey!;
            store.Files[key] = unsafeTemplate;
            var error = await Assert.ThrowsAsync<AppException>(async () =>
            {
                if (flow == "upload")
                {
                    TemplateFileFlowTests.Configured(store);
                    await new Application.Features.Templates.UploadTemplateFileHandler(
                        store,
                        store,
                        store,
                        inspector
                    ).HandleAsync(
                        new(store.Template.Id, unsafeTemplate, Guid.Empty, store.Latest.Revision),
                        default
                    );
                }
                else
                {
                    await TemplateFileFlowTests.Run(flow, store, inspector);
                }
            });
            Assert.Equal("WORKFLOW_TEMPLATE_UNSAFE", error.Code);
            Assert.Equal(
                flow switch
                {
                    "publish" => TemplateVersionStatus.PendingApproval,
                    "activate" => TemplateVersionStatus.Published,
                    _ => status,
                },
                store.Latest.Status
            );
            Assert.Equal(key, store.Latest.FileKey);
            Assert.Equal(0, store.Saves);
            Assert.Equal(0, store.Puts);
        }
    }

    [FileWorkerFact]
    public async Task Inspection_admission_precedes_buffering_and_cancellation_releases_slot()
    {
        var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        using var cancel = new CancellationTokenSource();
        var pending = DocumentExportSandbox.RunAsync(
            async token =>
            {
                entered.SetResult();
                await Task.Delay(Timeout.InfiniteTimeSpan, token);
                return Array.Empty<byte>();
            },
            cancel.Token
        );
        await entered.Task;
        var producerCalled = false;
        await Assert.ThrowsAsync<AppException>(() =>
            new TemplateFileInspector().InspectAsync(
                _ =>
                {
                    producerCalled = true;
                    return Task.FromResult(DocumentExportTests.CreateSampleTemplateDocx());
                },
                default
            )
        );
        Assert.False(producerCalled);
        await cancel.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(async () => await pending);
        Assert.NotEmpty(
            await new TemplateFileInspector().InspectAsync(
                _ => Task.FromResult(DocumentExportTests.CreateSampleTemplateDocx()),
                default
            )
        );
    }

    [FileWorkerFact]
    public void Inspection_operation_returns_only_ack_and_unknown_operation_is_rejected()
    {
        var result = DocumentExportSandbox.Run(
            JsonSerializer.SerializeToUtf8Bytes(
                new
                {
                    Operation = "inspect",
                    TemplateDocxBytes = DocumentExportTests.CreateSampleTemplateDocx(),
                }
            ),
            default
        );
        Assert.Equal(DocumentExportRequest.InspectionAcknowledgement.ToArray(), result);
        Assert.Throws<AppException>(() =>
            DocumentExportSandbox.Run(
                JsonSerializer.SerializeToUtf8Bytes(new { Operation = "unsupported" }),
                default
            )
        );
    }

    private static Document Document(string title = "Dummy export") =>
        new()
        {
            Title = title,
            PeriodStart = new DateOnly(2026, 1, 1),
            PeriodEnd = new DateOnly(2026, 12, 31),
        };

    private static DocumentVersion Version() =>
        new()
        {
            VersionNo = 1,
            VersionType = "AI_DRAFT",
            Content = "{\"revenue\":\"100 fake units\"}",
            ContentHash = "dummy-content-hash",
            CreatedAt = DateTimeOffset.UnixEpoch,
        };

    [FileWorkerFact]
    public void Real_worker_exports_docx_and_pdf()
    {
        var exporter = new DocumentFileExporter();
        Assert.True(exporter.Export(Document(), Version(), "docx").AsSpan().StartsWith("PK"u8));
        Assert.True(exporter.Export(Document(), Version(), "pdf").AsSpan().StartsWith("%PDF-"u8));
    }

    [FileWorkerFact]
    public void Template_policy_rejections_are_typed_and_never_fall_back()
    {
        var exporter = new DocumentFileExporter();
        foreach (
            var template in new[]
            {
                DocxTemplateValidatorTests.WithBody("<w:altChunk/>"),
                DocxTemplateValidatorTests.WithRelationship(
                    "image",
                    "https://example.invalid/DUMMY_PRIVATE_TEXT"
                ),
                DocxTemplateValidatorTests.WithBody("<w:fldSimple w:instr=\"DDEAUTO dummy\"/>"),
                Array.Empty<byte>(),
            }
        )
        {
            foreach (var format in new[] { "docx", "pdf" })
            {
                var error = Assert.Throws<AppException>(() =>
                    exporter.Export(Document(), Version(), format, templateDocxBytes: template)
                );
                Assert.Equal("WORKFLOW_TEMPLATE_UNSAFE", error.Code);
                Assert.DoesNotContain("DUMMY_PRIVATE_TEXT", error.Message);
            }
        }
        Assert.NotEmpty(exporter.Export(Document(), Version(), "docx"));
    }

    [FileWorkerFact]
    public void Approved_web_hyperlink_and_header_footer_survive_real_worker()
    {
        var exporter = new DocumentFileExporter();
        var template = DocxTemplateValidatorTests.WithRelationship(
            "hyperlink",
            "https://example.invalid/legal"
        );
        var bytes = exporter.Export(Document(), Version(), "docx", templateDocxBytes: template);
        using var archive = new ZipArchive(new MemoryStream(bytes), ZipArchiveMode.Read);
        using var reader = new StreamReader(
            archive.GetEntry("word/_rels/document.xml.rels")!.Open()
        );
        Assert.Contains("https://example.invalid/legal", reader.ReadToEnd());
        var pdf = exporter.Export(
            Document(),
            Version(),
            "pdf",
            templateDocxBytes: DocxTemplateValidatorTests.HeaderFooterTemplate()
        );
        Assert.True(pdf.AsSpan().StartsWith("%PDF-"u8));
        var metadata = Encoding.Latin1.GetString(pdf);
        Assert.True(
            metadata.Contains("LibreOffice", StringComparison.Ordinal)
                || metadata.Contains(
                    Convert.ToHexString(Encoding.BigEndianUnicode.GetBytes("LibreOffice")),
                    StringComparison.OrdinalIgnoreCase
                )
        );
    }

    [FileWorkerFact]
    public void Old_worker_without_policy_acknowledgement_is_rejected()
    {
        var previous = Environment.GetEnvironmentVariable("FILE_WORKER_EXPORT_IMAGE");
        try
        {
            Environment.SetEnvironmentVariable(
                "FILE_WORKER_EXPORT_IMAGE",
                "caps-file-export:fix03d"
            );
            var error = Assert.Throws<AppException>(() =>
                new DocumentFileExporter().Export(Document(), Version(), "docx")
            );
            Assert.Equal("WORKFLOW_EXPORT_UNAVAILABLE", error.Code);
        }
        finally
        {
            Environment.SetEnvironmentVariable("FILE_WORKER_EXPORT_IMAGE", previous);
        }
        Assert.NotEmpty(new DocumentFileExporter().Export(Document(), Version(), "docx"));
    }

    [FileWorkerFact]
    public void Template_fill_and_libreoffice_conversion_run_in_worker()
    {
        const string schema = """
            [{"id":"taxpayer_name","type":"text","anchor":{"block":0,"find":"[06]"}}]
            """;
        const string snapshot = """{"taxpayer_name":"Dummy Company"}""";
        var template = DocumentExportTests.CreateSampleTemplateDocx();
        var exporter = new DocumentFileExporter();
        var docx = exporter.Export(Document(), Version(), "docx", schema, template, snapshot);
        using var stream = new MemoryStream(docx);
        using var archive = new ZipArchive(stream, ZipArchiveMode.Read);
        using var reader = new StreamReader(archive.GetEntry("word/document.xml")!.Open());
        Assert.Contains("Dummy Company", reader.ReadToEnd());
        var pdf = exporter.Export(Document(), Version(), "pdf", schema, template, snapshot);
        Assert.True(pdf.AsSpan().StartsWith("%PDF-"u8));
        var metadata = Encoding.Latin1.GetString(pdf);
        var unicodeProducer = Encoding.BigEndianUnicode.GetBytes("LibreOffice");
        Assert.True(
            metadata.Contains("LibreOffice", StringComparison.Ordinal)
                || metadata.Contains(
                    Convert.ToHexString(unicodeProducer),
                    StringComparison.OrdinalIgnoreCase
                )
                || pdf.AsSpan().IndexOf(unicodeProducer) >= 0
        );
    }

    [FileWorkerFact]
    public void Worker_deadline_kills_descendants_and_next_job_works()
    {
        var previous = Environment.GetEnvironmentVariable("FILE_WORKER_EXPORT_IMAGE");
        try
        {
            Environment.SetEnvironmentVariable(
                "FILE_WORKER_EXPORT_IMAGE",
                "caps-file-probe:fix03d"
            );
            var payload = JsonSerializer.SerializeToUtf8Bytes(new { Title = "hang" });
            var error = Assert.Throws<AppException>(() =>
                DocumentExportSandbox.Run(payload, CancellationToken.None, TimeSpan.FromSeconds(2))
            );
            Assert.Equal("WORKFLOW_EXPORT_UNAVAILABLE", error.Code);
        }
        finally
        {
            Environment.SetEnvironmentVariable("FILE_WORKER_EXPORT_IMAGE", previous);
        }
        Assert.NotEmpty(new DocumentFileExporter().Export(Document(), Version(), "docx"));
    }

    [FileWorkerFact]
    public async Task Cancellation_stops_worker_and_bounds_queue()
    {
        var previous = Environment.GetEnvironmentVariable("FILE_WORKER_EXPORT_IMAGE");
        try
        {
            Environment.SetEnvironmentVariable(
                "FILE_WORKER_EXPORT_IMAGE",
                "caps-file-probe:fix03d"
            );
            using var cancel = new CancellationTokenSource();
            var job = Task.Run(() =>
                DocumentExportSandbox.Run(
                    JsonSerializer.SerializeToUtf8Bytes(new { Title = "hang" }),
                    cancel.Token
                )
            );
            await Task.Delay(800, CancellationToken.None);
            Assert.Throws<AppException>(() =>
                new DocumentFileExporter().Export(Document(), Version(), "docx")
            );
            await cancel.CancelAsync();
            await Assert.ThrowsAnyAsync<OperationCanceledException>(async () => await job);
        }
        finally
        {
            Environment.SetEnvironmentVariable("FILE_WORKER_EXPORT_IMAGE", previous);
        }
        Assert.NotEmpty(new DocumentFileExporter().Export(Document(), Version(), "docx"));
    }

    [FileWorkerFact]
    public void Excess_logs_and_missing_image_fail_closed_without_private_output()
    {
        var previous = Environment.GetEnvironmentVariable("FILE_WORKER_EXPORT_IMAGE");
        try
        {
            foreach (
                var image in new[] { "caps-file-probe:fix03d", "caps-absent-export-fixture:fix03d" }
            )
            {
                Environment.SetEnvironmentVariable("FILE_WORKER_EXPORT_IMAGE", image);
                var error = Assert.Throws<AppException>(() =>
                    new DocumentFileExporter().Export(Document("stderr"), Version(), "docx")
                );
                Assert.DoesNotContain("DUMMY_PRIVATE_TEXT", error.Message);
            }
        }
        finally
        {
            Environment.SetEnvironmentVariable("FILE_WORKER_EXPORT_IMAGE", previous);
        }
        Assert.NotEmpty(new DocumentFileExporter().Export(Document(), Version(), "docx"));
    }
}
