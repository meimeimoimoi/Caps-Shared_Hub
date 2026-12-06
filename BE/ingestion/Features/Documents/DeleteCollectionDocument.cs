using Caps.Common.Application;
using Caps.Ingestion.Services.Interfaces;
using ingestion.Services.Interfaces;

namespace Caps.Ingestion.Features.Documents;

public sealed record DeleteCollectionDocumentCommand(Guid DocumentId, Guid UserId, string Reason);

/// <summary>
/// Removes vectors that have no stored version. Vectors of a stored version go through the version delete,
/// which also soft-deletes the row; deleting them here would leave an INDEXED row without vectors.
/// </summary>
public sealed class DeleteCollectionDocumentHandler(
    IKnowledgeDocumentStore store,
    IAiServiceClient aiClient,
    ILogger<DeleteCollectionDocumentHandler> logger
) : ICommandHandler<DeleteCollectionDocumentCommand, int>
{
    public async Task<int> HandleAsync(
        DeleteCollectionDocumentCommand command,
        CancellationToken ct
    )
    {
        if (await store.GetDocumentWithSourceAsync(command.DocumentId, ct) is not null)
            throw IngestionErrors.CollectionDocumentHasVersion();

        var result = await CollectionAiCall.RunAsync(
            token => aiClient.DeleteDocumentVectorsAsync(command.DocumentId, token),
            ct
        );
        // No version row to keep the note in, so the log is the audit trail
        logger.LogWarning(
            "User {UserId} deleted {Count} orphan vectors of document {DocumentId}: {Reason}",
            command.UserId,
            result.DeletedCount,
            command.DocumentId,
            command.Reason.Trim()
        );
        return result.DeletedCount;
    }
}
