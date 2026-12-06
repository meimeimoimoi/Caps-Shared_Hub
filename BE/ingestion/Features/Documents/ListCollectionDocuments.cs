using Caps.Common.Application;
using Caps.Ingestion.Data;
using Caps.Ingestion.DTOs.Responses;
using ingestion.Services.Interfaces;
using Microsoft.EntityFrameworkCore;

namespace Caps.Ingestion.Features.Documents;

public sealed record ListCollectionDocumentsQuery;

/// <summary>Lists what the AI vector collection actually holds, matched to the version rows by id.</summary>
public sealed class ListCollectionDocumentsHandler(IngestionDbContext db, IAiServiceClient aiClient)
    : IQueryHandler<ListCollectionDocumentsQuery, IReadOnlyList<CollectionDocumentResponse>>
{
    public async Task<IReadOnlyList<CollectionDocumentResponse>> HandleAsync(
        ListCollectionDocumentsQuery query,
        CancellationToken ct
    )
    {
        var vectors = (
            await CollectionAiCall.RunAsync(aiClient.ListCollectionDocumentsAsync, ct)
        ).Documents;

        var ids = vectors
            .Select(v => Guid.TryParse(v.KnowledgeDocumentId, out var id) ? id : Guid.Empty)
            .Where(id => id != Guid.Empty)
            .ToList();
        var statuses = await db
            .KnowledgeDocuments.Where(x => ids.Contains(x.Id))
            .ToDictionaryAsync(x => x.Id.ToString(), x => x.Status, ct);

        return vectors
            .Select(v => new CollectionDocumentResponse(
                v.KnowledgeDocumentId,
                v.DocumentNumber,
                v.DocumentTitle,
                v.ChunkCount,
                statuses.GetValueOrDefault(v.KnowledgeDocumentId.ToLowerInvariant())
            ))
            .OrderBy(x => x.Status is not null)
            .ThenBy(x => x.DocumentNumber)
            .ToList();
    }
}
