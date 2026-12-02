using System.Text.Json;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Domain.Exceptions;
using Caps.Workflow.Domain.Workspace;
using static Caps.Workflow.Application.Features.Documents.DTOs.DocumentDtos;

namespace Caps.Workflow.Application.Features.Documents;

/// <summary>Use case for capturing an immutable input form snapshot for a document.</summary>
public static class CreateInputSnapshot
{
    /// <summary>Command to save a new form input snapshot for a document.</summary>
    public sealed record CreateInputSnapshotCommand(
        Guid DocumentId,
        Guid UserId,
        string Data,
        int? ExpectedRevision = null
    );

    /// <summary>Handles versioning and persisting an immutable input snapshot.</summary>
    public sealed class CreateInputSnapshotHandler(
        IDocumentRepository documentRepository,
        IInputSnapshotRepository inputSnapshotRepository,
        IUnitOfWork unitOfWork,
        TimeProvider timeProvider
    ) : ICommandHandler<CreateInputSnapshotCommand, InputSnapshotDto>
    {
        public async Task<InputSnapshotDto> HandleAsync(
            CreateInputSnapshotCommand command,
            CancellationToken ct
        )
        {
            var document = await documentRepository.GetByIdAsync(command.DocumentId, ct);
            if (document is null)
            {
                throw WorkflowErrors.DocumentNotFound(command.DocumentId);
            }

            if (document.OwnerUserId != command.UserId)
            {
                throw WorkflowErrors.DocumentAccessDenied();
            }

            var data = JsonInput.OrEmptyObject(command.Data, "data");
            // shortcut: only documents pinned to a template version are checked (the app always pins); look up the published version if other clients create unpinned ones
            if (DocumentSummaryDto.ReadPinnedTemplateVersion(document.Metadata) is { } versionId)
            {
                var schema = await documentRepository.GetTemplateFieldSchemaAsync(versionId, ct);
                if (TemplateFields.TryParse(schema) is { } fields)
                {
                    using var input = JsonDocument.Parse(data);
                    if (TemplateFields.FindInvalidInput(fields, input.RootElement) is { } reason)
                    {
                        throw Domain.WorkflowErrors.InputInvalid(reason);
                    }
                }
            }
            var nextVersionNo = await inputSnapshotRepository.GetNextVersionNoAsync(
                command.DocumentId,
                ct
            );
            if (command.ExpectedRevision is { } revision && revision != nextVersionNo - 1)
                throw WorkflowErrors.InputRevisionChanged();

            var now = timeProvider.GetUtcNow();

            var snapshot = new InputSnapshot
            {
                Id = UuidV7.NewGuid(),
                DocumentId = command.DocumentId,
                VersionNo = nextVersionNo,
                Data = data,
                CreatedBy = command.UserId,
                CreatedAt = now,
            };

            document.UpdatedAt = now;

            await inputSnapshotRepository.AddAsync(snapshot, ct);
            try
            {
                await unitOfWork.SaveChangesAsync(ct);
            }
            catch (UniqueConstraintException)
            {
                throw command.ExpectedRevision.HasValue
                    ? WorkflowErrors.InputRevisionChanged()
                    : WorkflowErrors.SnapshotConflict();
            }

            return new InputSnapshotDto(
                snapshot.Id,
                snapshot.DocumentId,
                snapshot.VersionNo,
                snapshot.Data,
                snapshot.CreatedBy,
                snapshot.CreatedAt
            );
        }
    }
}
