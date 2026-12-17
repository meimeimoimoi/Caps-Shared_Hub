using System.Globalization;
using Caps.Common.Application;
using Caps.Ingestion.Constants;
using Caps.Ingestion.Dtos;
using Caps.Ingestion.DTOs.Requests;
using Caps.Ingestion.Services.Interfaces;
using ingestion.Services.Interfaces;
using static Caps.Ingestion.Dtos.AiServiceDtos;

namespace Caps.Ingestion.Features.Documents;

/// <summary>Updates metadata of an orphan collection document in Qdrant without a Postgres version row.</summary>
public sealed record UpdateCollectionDocumentMetadataCommand(
    Guid DocumentId,
    Guid UserId,
    UpdateDocumentMetadataRequest Request
);

/// <summary>
/// Synchronizes validity dates and lifecycle status for orphan collection vectors in Qdrant.
/// Documents backed by a stored Postgres version must go through the version metadata endpoint instead.
/// </summary>
public sealed class UpdateCollectionDocumentMetadataHandler(
    IKnowledgeDocumentStore store,
    IAiServiceClient aiClient,
    ILogger<UpdateCollectionDocumentMetadataHandler> logger
) : ICommandHandler<UpdateCollectionDocumentMetadataCommand, DocumentActionResponseDto>
{
    public async Task<DocumentActionResponseDto> HandleAsync(
        UpdateCollectionDocumentMetadataCommand command,
        CancellationToken ct
    )
    {
        var request = command.Request;
        var updateFrom = request.EffectiveFrom.HasValue;
        var updateTo = request.EffectiveTo.HasValue || request.ClearEffectiveTo;
        var normalizedStatus = NormalizeLifecycleStatus(request.Status);

        if (!updateFrom && !updateTo && normalizedStatus is null)
        {
            throw IngestionErrors.MetadataUpdateEmpty();
        }

        if (normalizedStatus is not null && string.IsNullOrWhiteSpace(request.Reason))
        {
            throw IngestionErrors.StatusReasonRequired();
        }

        if (
            !request.ClearEffectiveTo
            && request.EffectiveFrom.HasValue
            && request.EffectiveTo.HasValue
            && request.EffectiveFrom > request.EffectiveTo
        )
        {
            throw IngestionErrors.InvalidEffectivePeriod();
        }

        if (await store.GetDocumentWithSourceAsync(command.DocumentId, ct) is not null)
        {
            throw IngestionErrors.CollectionDocumentHasVersion();
        }

        var qdrantStatus = normalizedStatus switch
        {
            null => null,
            DocumentStatuses.Indexed => DocumentStatuses.Approved,
            _ => normalizedStatus,
        };

        var aiReq = new AiUpdateMetadataRequestDto(
            EffectiveFrom: request.EffectiveFrom?.ToString(
                "yyyy-MM-dd",
                CultureInfo.InvariantCulture
            ),
            EffectiveTo: request.ClearEffectiveTo
                ? null
                : request.EffectiveTo?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            ClearEffectiveTo: request.ClearEffectiveTo,
            Status: qdrantStatus
        );

        var result = await CollectionAiCall.RunAsync(
            token => aiClient.UpdateDocumentMetadataAsync(command.DocumentId, aiReq, token),
            ct
        );

        // No version row to keep the note in, so the log is the audit trail
        logger.LogWarning(
            "User {UserId} updated metadata on {MatchedCount} orphan vectors of document {DocumentId} (effectiveFrom={EffectiveFrom}, effectiveTo={EffectiveTo}, clearEffectiveTo={ClearEffectiveTo}, status={Status}): {Reason}",
            command.UserId,
            result.MatchedCount,
            command.DocumentId,
            aiReq.EffectiveFrom,
            aiReq.EffectiveTo,
            aiReq.ClearEffectiveTo,
            normalizedStatus,
            request.Reason?.Trim()
        );

        return new DocumentActionResponseDto
        {
            DocumentId = command.DocumentId,
            Status = normalizedStatus ?? DocumentStatuses.Indexed,
            Message = "Metadata tài liệu đã được cập nhật.",
            TotalChunksIndexed = result.MatchedCount,
        };
    }

    private static string? NormalizeLifecycleStatus(string? status)
    {
        if (string.IsNullOrWhiteSpace(status))
        {
            return null;
        }

        var normalized = status.Trim().ToUpperInvariant();
        if (DocumentStatuses.HasVectorLifecycle(normalized))
        {
            return normalized;
        }

        throw IngestionErrors.InvalidLifecycleStatus(status);
    }
}
