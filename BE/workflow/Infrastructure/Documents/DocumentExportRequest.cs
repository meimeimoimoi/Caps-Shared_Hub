using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Infrastructure.Documents;

internal sealed record DocumentExportRequest(
    string Title,
    DateOnly PeriodStart,
    DateOnly PeriodEnd,
    int VersionNo,
    string VersionType,
    string Content,
    string ContentHash,
    DateTimeOffset CreatedAt,
    string? DraftAssessment,
    string? Citations,
    string Format,
    string? TemplateFieldSchemaJson,
    byte[]? TemplateDocxBytes,
    string? SnapshotInputJson,
    bool HasStoredFile = false,
    string Operation = "export"
)
{
    internal static ReadOnlySpan<byte> ResponseHeader => "CAPS-EXPORT-E2\n"u8;

    internal static ReadOnlySpan<byte> InspectionAcknowledgement => "INSPECTED\n"u8;

    public byte[] Render() =>
        DocumentExportProcessor.Export(
            new Document
            {
                Title = Title,
                PeriodStart = PeriodStart,
                PeriodEnd = PeriodEnd,
            },
            CreateVersion(),
            Format,
            TemplateFieldSchemaJson,
            TemplateDocxBytes,
            SnapshotInputJson
        );

    internal DocumentVersion CreateVersion() =>
        new()
        {
            VersionNo = VersionNo,
            VersionType = VersionType,
            Content = Content,
            ContentHash = ContentHash,
            CreatedAt = CreatedAt,
            DraftAssessment = DraftAssessment,
            Citations = Citations,
            // DraftContent depends on presence only; never forward storage paths or signed URLs.
            FileUrl = HasStoredFile ? "stored" : null,
        };
}
