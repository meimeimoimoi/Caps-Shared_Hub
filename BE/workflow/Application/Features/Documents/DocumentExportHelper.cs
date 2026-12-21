using System.Text.Json;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Domain.Exceptions;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Features.Documents;

/// <summary>Shared ownership checks, naming, format, and metadata helpers for document version downloads and exports.</summary>
internal static class DocumentExportHelper
{
    public const string Pdf = "pdf";
    public const string Docx = "docx";

    public static async Task<(Document Document, DocumentVersion Version)> LoadOwnedVersionAsync(
        IDocumentRepository documentRepository,
        IDocumentVersionRepository versionRepository,
        Guid documentId,
        Guid versionId,
        Guid userId,
        CancellationToken ct,
        IEnumerable<IBusinessErasure>? erasureRequests = null,
        ILocalRetention? retention = null
    )
    {
        var document = await documentRepository.GetByIdAsync(documentId, ct);
        if (document is null)
        {
            throw WorkflowErrors.DocumentNotFound(documentId);
        }

        if (document.OwnerUserId != userId)
        {
            throw WorkflowErrors.DocumentAccessDenied();
        }

        var version = await versionRepository.GetByIdAsync(versionId, ct);
        if (version is null || version.DocumentId != document.Id)
        {
            throw WorkflowErrors.DocumentVersionNotFound(versionId);
        }

        await EnsureArchiveAccessAsync(version, retention, ct);

        if (
            (version.VersionType != Document.ExternalFile || retention is not null)
            && erasureRequests?.SingleOrDefault() is { } erasure
            && await erasure.IsExportBlockedAsync(document.Id, version.Id, ct)
        )
        {
            throw WorkflowErrors.DocumentVersionNotFound(versionId);
        }

        // The client reads the expert's revision on the case; the file comes only once they accept it, so a
        // download cannot be followed by a dispute that refunds half the fee
        // shortcut: any paid case still open on the document holds it, check that version's own case if two run at once
        if (
            version.VersionType == DocumentVersion.ExpertReviewed
            && document.Status == Document.InReview
        )
        {
            throw WorkflowErrors.ReviewResultNotAccepted();
        }

        if (retention is not null && version.IsImmutable)
            await retention.LoadSnapshotAsync(version, userId, false, ct);
        return (document, version);
    }

    internal static async Task EnsureArchiveAccessAsync(
        DocumentVersion version,
        ILocalRetention? retention,
        CancellationToken ct
    )
    {
        if (
            retention is not null
            && version.IsImmutable
            && (
                (
                    version.ReviewCaseId is { } reviewId
                    && !await retention.WithinDownloadWindowAsync(reviewId, ct)
                )
                || (
                    version.VersionType == DocumentVersion.ExpertReviewed
                    && !version.ReviewCaseId.HasValue
                )
            )
        )
        {
            throw WorkflowErrors.DocumentVersionNotFound(version.Id);
        }
    }

    public static string NormalizeFormat(string? format) =>
        format?.Trim().ToLowerInvariant() switch
        {
            Docx => Docx,
            _ => Pdf,
        };

    public static string ContentTypeForFormat(string format) =>
        format == Docx
            ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            : "application/pdf";

    public static string BuildExportFileName(string title, int versionNo, string extension)
    {
        var safeTitle = string.Concat(title.Split(Path.GetInvalidFileNameChars()))
            .Trim()
            .Replace(" ", "_");
        if (string.IsNullOrWhiteSpace(safeTitle))
        {
            safeTitle = "document";
        }
        return $"{safeTitle}_v{versionNo}.{extension}";
    }

    public static (string ContentType, string FileName) ReadStoredFileMetadata(
        string contentJson,
        int versionNo
    )
    {
        try
        {
            using var doc = JsonDocument.Parse(contentJson);
            var root = doc.RootElement;
            if (root.ValueKind == JsonValueKind.Object)
            {
                var contentType = ReadString(root, "contentType") ?? "application/octet-stream";
                var fileName = ReadString(root, "fileName") ?? $"document-v{versionNo}";
                return (contentType, fileName);
            }
        }
        catch (JsonException)
        {
            // Fall back to safe defaults if metadata JSON is malformed
        }

        return ("application/octet-stream", $"document-v{versionNo}");
    }

    private static string? ReadString(JsonElement root, string propertyName) =>
        root.TryGetProperty(propertyName, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString()
            : null;
}
