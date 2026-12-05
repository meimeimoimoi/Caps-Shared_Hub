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
    // The shared HttpClient waits 10 min for embedding; a listing should fail fast when ai-service is down
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(30);

    public async Task<IReadOnlyList<CollectionDocumentResponse>> HandleAsync(
        ListCollectionDocumentsQuery query,
        CancellationToken ct
    )
    {
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(Timeout);
        List<Dtos.AiServiceDtos.AiCollectionDocumentDto> vectors;
        try
        {
            vectors = (await aiClient.ListCollectionDocumentsAsync(cts.Token)).Documents;
        }
        catch (HttpRequestException)
        {
            throw IngestionErrors.AiServiceUnavailable("AI vector service is unavailable.");
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw IngestionErrors.AiServiceUnavailable("AI vector service timed out.");
        }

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
