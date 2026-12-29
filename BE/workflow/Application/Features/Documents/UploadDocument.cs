using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Domain.Workspace;
using static Caps.Workflow.Application.Features.Documents.DTOs.DocumentDtos;

namespace Caps.Workflow.Application.Features.Documents;

/// <summary>Use case for creating a document from a file the client uploads.</summary>
public static class UploadDocument
{
    /// <summary>Command to create a document whose first version is the uploaded file.</summary>
    public sealed record UploadDocumentCommand(
        Guid UserId,
        string Title,
        DateOnly PeriodStart,
        DateOnly PeriodEnd,
        string? FileName,
        byte[] Content,
        string? ParsedContent = null,
        Guid? TemplateId = null,
        bool Supporting = false
    );

    /// <summary>Stores the file, then saves the document; a failed save removes the stored bytes.</summary>
    public sealed class UploadDocumentHandler(
        IDocumentRepository documents,
        IObjectStorage storage,
        IUnitOfWork unitOfWork,
        TimeProvider clock,
        ITemplateRepository? templates = null,
        IFileActivity? activity = null
    ) : ICommandHandler<UploadDocumentCommand, DocumentVersionSummaryDto>
    {
        public async Task<DocumentVersionSummaryDto> HandleAsync(
            UploadDocumentCommand command,
            CancellationToken ct
        )
        {
            if (command.TemplateId is { } templateId && templates is not null)
            {
                _ =
                    await templates.FindPublishedAsync(templateId, ct)
                    ?? throw Domain.WorkflowErrors.TemplateNotFound();
            }
            var document = Document.Upload(
                command.UserId,
                command.Title,
                command.PeriodStart,
                command.PeriodEnd,
                command.FileName,
                command.Content,
                clock.GetUtcNow(),
                command.ParsedContent,
                command.TemplateId,
                command.Supporting
            );
            var version = document.Versions.Single();
            var contentType = System
                .Text.Json.JsonDocument.Parse(version.Content)
                .RootElement.GetProperty("contentType")
                .GetString()!;

            await storage.PutCheckedAsync(
                version.FileUrl!,
                command.Content,
                contentType,
                command.UserId,
                document.Id,
                version.Id,
                false,
                activity,
                ct
            );
            await documents.AddAsync(document, ct);
            try
            {
                await unitOfWork.SaveChangesAsync(ct);
            }
            catch
            {
                // Nothing points at the stored bytes any more
                await storage.DeleteQuietlyAsync(version.FileUrl!);
                throw;
            }
            return new DocumentVersionSummaryDto(
                version.Id,
                version.DocumentId,
                version.VersionNo,
                version.VersionType,
                version.InputSnapshotId,
                version.TemplateVersionId,
                version.ContentHash,
                version.IsImmutable,
                version.CreatedBy,
                version.CreatedAt
            );
        }
    }
}
