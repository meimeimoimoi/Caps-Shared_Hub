using System.Text.Json;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Infrastructure.Documents;

/// <summary>Exports files only through the resource-limited, offline worker.</summary>
public sealed class DocumentFileExporter : IDocumentFileExporter
{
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
        var input = new DocumentExportRequest(
            document.Title,
            document.PeriodStart,
            document.PeriodEnd,
            version.VersionNo,
            version.VersionType,
            version.Content,
            version.ContentHash,
            version.CreatedAt,
            version.DraftAssessment,
            version.Citations,
            format,
            templateFieldSchemaJson,
            templateDocxBytes,
            snapshotInputJson,
            version.FileUrl is not null
        );
        var result = DocumentExportSandbox.Run(
            () => JsonSerializer.SerializeToUtf8Bytes(input),
            ct
        );
        var signature = string.Equals(format, "docx", StringComparison.OrdinalIgnoreCase)
            ? "PK"u8
            : "%PDF-"u8;
        if (!result.AsSpan().StartsWith(signature))
        {
            throw Domain.Exceptions.WorkflowErrors.DocumentExportUnavailable();
        }
        return result;
    }
}
