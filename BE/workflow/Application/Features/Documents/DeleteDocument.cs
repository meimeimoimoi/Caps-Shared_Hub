using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Domain.Exceptions;

namespace Caps.Workflow.Application.Features.Documents;

/// <summary>Use case for deleting a document the client no longer needs (e.g. a mistaken upload).</summary>
public static class DeleteDocument
{
    /// <summary>Command to delete one owned document.</summary>
    public sealed record DeleteDocumentCommand(Guid DocumentId, Guid UserId);

    /// <summary>
    /// Deletes the document with its versions and snapshots, then removes the stored files; a file that cannot be
    /// removed is left behind, since nothing points at it any more.
    /// </summary>
    public sealed class DeleteDocumentHandler(
        IDocumentRepository documents,
        IDocumentVersionRepository versions,
        IDocumentDeletion deletion,
        IObjectStorage storage,
        IUnitOfWork unitOfWork,
        IEnumerable<IBusinessErasure>? erasureRequests = null
    ) : ICommandHandler<DeleteDocumentCommand>
    {
        public async Task HandleAsync(DeleteDocumentCommand command, CancellationToken ct)
        {
            var document =
                await documents.GetByIdAsync(command.DocumentId, ct)
                ?? throw WorkflowErrors.DocumentNotFound(command.DocumentId);
            if (erasureRequests?.SingleOrDefault() is { } erasure)
            {
                if (document.OwnerUserId != command.UserId)
                    throw WorkflowErrors.DocumentAccessDenied();
                await erasure.DeletePersonalAsync(document.Id, command.UserId, ct);
                return;
            }

            var hasReviewCase = await deletion.HasReviewCaseAsync(document.Id, ct);
            document.EnsureDeletableBy(command.UserId, hasReviewCase);
            var fileKeys = (await versions.GetByDocumentIdAsync(document.Id, ct))
                .Select(v => v.FileUrl)
                .OfType<string>()
                .ToList();
            if (fileKeys.Any(key => key.StartsWith("d03/", StringComparison.Ordinal)))
                throw WorkflowErrors.DocumentInUse();

            deletion.Remove(document);
            await unitOfWork.SaveChangesAsync(ct);

            foreach (var key in fileKeys)
            {
                await storage.DeleteQuietlyAsync(key);
            }
        }
    }
}
