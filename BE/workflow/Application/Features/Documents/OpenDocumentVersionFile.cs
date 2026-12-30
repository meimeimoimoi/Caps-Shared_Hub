using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Features.Documents;

/// <summary>Use case for streaming or exporting the file of a document version owned by the caller.</summary>
public static class OpenDocumentVersionFile
{
    /// <summary>Query to open a stored file or export an AI/expert draft version as PDF or DOCX.</summary>
    public sealed record OpenDocumentVersionFileQuery(
        Guid DocumentId,
        Guid VersionId,
        Guid UserId,
        string? Format
    );

    /// <summary>Verifies document ownership and returns either the uploaded file stream or generated PDF/DOCX bytes.</summary>
    public sealed class OpenDocumentVersionFileHandler(
        IDocumentRepository documentRepository,
        IDocumentVersionRepository versionRepository,
        IObjectStorage objectStorage,
        IDocumentFileExporter fileExporter,
        ITemplateRepository? templateRepository = null,
        IInputSnapshotRepository? snapshotRepository = null,
        IEnumerable<IBusinessErasure>? erasureRequests = null,
        ILocalRetention? retention = null
    ) : IQueryHandler<OpenDocumentVersionFileQuery, AttachmentFile>
    {
        public async Task<AttachmentFile> HandleAsync(
            OpenDocumentVersionFileQuery query,
            CancellationToken ct
        )
        {
            var (document, version) = await DocumentExportHelper.LoadOwnedVersionAsync(
                documentRepository,
                versionRepository,
                query.DocumentId,
                query.VersionId,
                query.UserId,
                ct,
                erasureRequests,
                retention
            );

            var receipt = new VersionDelivery(
                query.UserId,
                document.Id,
                version.Id,
                version.VersionNo,
                version.ReviewCaseId
            );
            if (version.VersionType == Document.ExternalFile)
            {
                if (version.FileUrl is not { } storageKey)
                {
                    throw Domain.WorkflowErrors.AttachmentNotFound();
                }

                var (storedContentType, storedFileName) =
                    DocumentExportHelper.ReadStoredFileMetadata(version.Content, version.VersionNo);
                var archived =
                    retention is null || !version.IsImmutable
                        ? null
                        : await retention.LoadSnapshotAsync(version, query.UserId, true, ct);
                var stream = archived ?? await objectStorage.OpenAsync(storageKey, ct);
                return new AttachmentFile(stream, storedContentType, storedFileName)
                {
                    VersionDelivery = receipt,
                };
            }

            string? fieldSchema = null;
            byte[]? templateDocxBytes = null;
            if (version.TemplateVersionId.HasValue && templateRepository is null)
            {
                throw Domain.Exceptions.WorkflowErrors.DocumentExportUnavailable();
            }
            if (templateRepository is not null)
            {
                TemplateVersion? templateVersion = null;
                if (version.TemplateVersionId is { } tvId)
                {
                    templateVersion =
                        await templateRepository.FindReleasedVersionAsync(tvId, ct)
                        ?? throw Domain.Exceptions.WorkflowErrors.DocumentExportUnavailable();
                }
                else if (document.TemplateId is { } templateId)
                {
                    // Pausing the template must not take the form away from a document already made
                    templateVersion = await templateRepository.FindPublishedVersionAsync(
                        templateId,
                        ct
                    );
                }

                fieldSchema = templateVersion?.FieldSchema;
                if (templateVersion?.FileKey is { } fileKey)
                {
                    templateDocxBytes = await Common.TemplateFileReader.ReadAsync(
                        objectStorage,
                        fileKey,
                        ct
                    );
                }
            }

            string? snapshotInputJson = null;
            if (snapshotRepository is not null && version.InputSnapshotId is { } snapshotId)
            {
                var snapshot = await snapshotRepository.GetByIdAsync(snapshotId, ct);
                snapshotInputJson = snapshot?.Data;
            }

            var format = DocumentExportHelper.NormalizeFormat(query.Format);
            var bytes = fileExporter.Export(
                document,
                version,
                format,
                fieldSchema,
                templateDocxBytes,
                snapshotInputJson,
                ct
            );
            var fileName = DocumentExportHelper.BuildExportFileName(
                document.Title,
                version.VersionNo,
                format
            );
            var contentType = DocumentExportHelper.ContentTypeForFormat(format);

            return new AttachmentFile(new MemoryStream(bytes), contentType, fileName)
            {
                VersionDelivery = receipt,
            };
        }
    }
}
