using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Infrastructure.Documents;

/// <summary>
/// Exports document versions (AI drafts and expert reviews) into DOCX or PDF.
/// Preserves the uploaded Word template layout when available and falls back to structured rendering otherwise.
/// </summary>
public sealed class DocumentFileExporter : IDocumentFileExporter
{
    public byte[] Export(
        Document document,
        DocumentVersion version,
        string format,
        string? templateFieldSchemaJson = null,
        byte[]? templateDocxBytes = null,
        string? snapshotInputJson = null
    )
    {
        var isDocx = string.Equals(format, "docx", StringComparison.OrdinalIgnoreCase);

        if (templateDocxBytes is { Length: > 0 })
        {
            var (fills, appendix) = DocumentExportModelBuilder.BuildTemplateFillData(
                document,
                version,
                templateFieldSchemaJson,
                snapshotInputJson
            );
            var filledDocx = DocxTemplateFiller.FillAndAppendAppendix(
                templateDocxBytes,
                fills,
                appendix
            );

            if (isDocx)
            {
                return filledDocx;
            }

            var convertedPdf = DocxToPdfConverter.TryConvert(filledDocx);
            if (convertedPdf is { Length: > 0 })
            {
                return convertedPdf;
            }
        }

        var model = DocumentExportModelBuilder.BuildFallbackModel(
            document,
            version,
            templateFieldSchemaJson,
            snapshotInputJson
        );
        return isDocx ? FallbackDocxRenderer.Render(model) : FallbackPdfRenderer.Render(model);
    }
}
