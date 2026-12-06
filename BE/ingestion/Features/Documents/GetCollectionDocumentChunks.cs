using Caps.Common.Application;
using ingestion.Services.Interfaces;
using static Caps.Ingestion.Dtos.AiServiceDtos;

namespace Caps.Ingestion.Features.Documents;

public sealed record GetCollectionDocumentChunksQuery(Guid DocumentId);

/// <summary>Reads the chunks the AI holds for one document, straight from the vector collection.</summary>
public sealed class GetCollectionDocumentChunksHandler(IAiServiceClient aiClient)
    : IQueryHandler<GetCollectionDocumentChunksQuery, IReadOnlyList<AiDocumentChunkDto>>
{
    public async Task<IReadOnlyList<AiDocumentChunkDto>> HandleAsync(
        GetCollectionDocumentChunksQuery query,
        CancellationToken ct
    )
    {
        var result = await CollectionAiCall.RunAsync(
            token => aiClient.GetDocumentChunksAsync(query.DocumentId, token),
            ct
        );
        return result.Chunks;
    }
}
