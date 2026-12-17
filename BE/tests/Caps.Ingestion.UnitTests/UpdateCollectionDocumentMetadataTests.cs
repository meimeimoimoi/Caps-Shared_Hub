using System.Net;
using Caps.Common.Domain;
using Caps.Ingestion.Constants;
using Caps.Ingestion.DTOs.Requests;
using Caps.Ingestion.Entities;
using Caps.Ingestion.Features.Documents;
using Caps.Ingestion.Services.Interfaces;
using ingestion.Services.Interfaces;
using Microsoft.Extensions.Logging;
using static Caps.Ingestion.Dtos.AiServiceDtos;

namespace Caps.Ingestion.UnitTests;

public sealed class UpdateCollectionDocumentMetadataTests
{
    private static readonly Guid AdminId = Guid.NewGuid();
    private static readonly Guid DocId = Guid.NewGuid();

    [Fact]
    public async Task Rejects_when_postgres_version_exists()
    {
        var store = new FakeStore { ExistingDocument = CreateDocument(DocId) };
        var ai = new FakeAiClient();
        var logger = new RecordingLogger<UpdateCollectionDocumentMetadataHandler>();
        var handler = new UpdateCollectionDocumentMetadataHandler(store, ai, logger);

        var ex = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(
                new(
                    DocId,
                    AdminId,
                    new UpdateDocumentMetadataRequest { EffectiveFrom = new DateOnly(2025, 1, 1) }
                ),
                CancellationToken.None
            )
        );

        Assert.Equal("COLLECTION_DOCUMENT_HAS_VERSION", ex.Code);
        Assert.Equal(ErrorType.Conflict, ex.Type);
        Assert.Null(ai.LastMetadataRequest);
        Assert.Empty(logger.Entries);
    }

    [Fact]
    public async Task Rejects_empty_metadata_update()
    {
        var ai = new FakeAiClient();
        var handler = new UpdateCollectionDocumentMetadataHandler(
            new FakeStore(),
            ai,
            new RecordingLogger<UpdateCollectionDocumentMetadataHandler>()
        );

        var ex = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(
                new(DocId, AdminId, new UpdateDocumentMetadataRequest { Status = "   " }),
                CancellationToken.None
            )
        );

        Assert.Equal("METADATA_UPDATE_EMPTY", ex.Code);
        Assert.Equal(ErrorType.Validation, ex.Type);
        Assert.Null(ai.LastMetadataRequest);
    }

    [Theory]
    [InlineData("PENDING")]
    [InlineData("APPROVED")]
    [InlineData("REJECTED")]
    [InlineData("DELETED")]
    [InlineData("UNKNOWN")]
    public async Task Rejects_invalid_lifecycle_status(string status)
    {
        var ai = new FakeAiClient();
        var handler = new UpdateCollectionDocumentMetadataHandler(
            new FakeStore(),
            ai,
            new RecordingLogger<UpdateCollectionDocumentMetadataHandler>()
        );

        var ex = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(
                new(
                    DocId,
                    AdminId,
                    new UpdateDocumentMetadataRequest { Status = status, Reason = "Correction" }
                ),
                CancellationToken.None
            )
        );

        Assert.Equal("INVALID_DOCUMENT_STATUS", ex.Code);
        Assert.Equal(ErrorType.Validation, ex.Type);
        Assert.Null(ai.LastMetadataRequest);
    }

    [Fact]
    public async Task Requires_reason_when_status_is_provided()
    {
        var ai = new FakeAiClient();
        var handler = new UpdateCollectionDocumentMetadataHandler(
            new FakeStore(),
            ai,
            new RecordingLogger<UpdateCollectionDocumentMetadataHandler>()
        );

        var ex = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(
                new(
                    DocId,
                    AdminId,
                    new UpdateDocumentMetadataRequest { Status = "EXPIRED", Reason = "  " }
                ),
                CancellationToken.None
            )
        );

        Assert.Equal("STATUS_REASON_REQUIRED", ex.Code);
        Assert.Equal(ErrorType.Validation, ex.Type);
        Assert.Null(ai.LastMetadataRequest);
    }

    [Fact]
    public async Task Rejects_effective_from_after_effective_to()
    {
        var ai = new FakeAiClient();
        var handler = new UpdateCollectionDocumentMetadataHandler(
            new FakeStore(),
            ai,
            new RecordingLogger<UpdateCollectionDocumentMetadataHandler>()
        );

        var ex = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(
                new(
                    DocId,
                    AdminId,
                    new UpdateDocumentMetadataRequest
                    {
                        EffectiveFrom = new DateOnly(2026, 6, 1),
                        EffectiveTo = new DateOnly(2026, 5, 1),
                    }
                ),
                CancellationToken.None
            )
        );

        Assert.Equal("INVALID_EFFECTIVE_PERIOD", ex.Code);
        Assert.Equal(ErrorType.Validation, ex.Type);
        Assert.Null(ai.LastMetadataRequest);
    }

    [Fact]
    public async Task Maps_indexed_status_to_approved_for_qdrant_and_logs_audit_trail()
    {
        var ai = new FakeAiClient { NextMatchedCount = 9 };
        var logger = new RecordingLogger<UpdateCollectionDocumentMetadataHandler>();
        var handler = new UpdateCollectionDocumentMetadataHandler(new FakeStore(), ai, logger);

        var result = await handler.HandleAsync(
            new(
                DocId,
                AdminId,
                new UpdateDocumentMetadataRequest
                {
                    EffectiveFrom = new DateOnly(2024, 3, 15),
                    Status = " indexed ",
                    Reason = " Reopened after verification ",
                }
            ),
            CancellationToken.None
        );

        Assert.Equal(DocId, result.DocumentId);
        Assert.Equal(DocumentStatuses.Indexed, result.Status);
        Assert.Equal(9, result.TotalChunksIndexed);
        Assert.Equal("Metadata tài liệu đã được cập nhật.", result.Message);

        Assert.Equal(DocId, ai.LastDocumentId);
        Assert.NotNull(ai.LastMetadataRequest);
        Assert.Equal("2024-03-15", ai.LastMetadataRequest!.EffectiveFrom);
        Assert.Null(ai.LastMetadataRequest.EffectiveTo);
        Assert.False(ai.LastMetadataRequest.ClearEffectiveTo);
        Assert.Equal(DocumentStatuses.Approved, ai.LastMetadataRequest.Status);

        var entry = Assert.Single(logger.Entries);
        Assert.Equal(LogLevel.Warning, entry.Level);
        Assert.Contains(AdminId.ToString(), entry.Message);
        Assert.Contains(DocId.ToString(), entry.Message);
        Assert.Contains("9", entry.Message);
        Assert.Contains("Reopened after verification", entry.Message);
    }

    [Theory]
    [InlineData("expired", DocumentStatuses.Expired)]
    [InlineData("REVOKED", DocumentStatuses.Revoked)]
    [InlineData(" archived ", DocumentStatuses.Archived)]
    public async Task Passes_non_indexed_lifecycle_statuses_through_to_qdrant(
        string inputStatus,
        string expectedStatus
    )
    {
        var ai = new FakeAiClient { NextMatchedCount = 5 };
        var logger = new RecordingLogger<UpdateCollectionDocumentMetadataHandler>();
        var handler = new UpdateCollectionDocumentMetadataHandler(new FakeStore(), ai, logger);

        var result = await handler.HandleAsync(
            new(
                DocId,
                AdminId,
                new UpdateDocumentMetadataRequest
                {
                    Status = inputStatus,
                    Reason = " Superseded by new decree ",
                }
            ),
            CancellationToken.None
        );

        Assert.Equal(expectedStatus, result.Status);
        Assert.Equal(5, result.TotalChunksIndexed);
        Assert.Equal(expectedStatus, ai.LastMetadataRequest?.Status);
        var entry = Assert.Single(logger.Entries);
        Assert.Equal(LogLevel.Warning, entry.Level);
        Assert.Contains("Superseded by new decree", entry.Message);
    }

    [Fact]
    public async Task Clears_effective_to_without_requiring_reason_and_defaults_status_to_indexed()
    {
        var ai = new FakeAiClient { NextMatchedCount = 3 };
        var logger = new RecordingLogger<UpdateCollectionDocumentMetadataHandler>();
        var handler = new UpdateCollectionDocumentMetadataHandler(new FakeStore(), ai, logger);

        var result = await handler.HandleAsync(
            new(
                DocId,
                AdminId,
                new UpdateDocumentMetadataRequest
                {
                    EffectiveFrom = new DateOnly(2026, 6, 1),
                    EffectiveTo = new DateOnly(2025, 1, 1),
                    ClearEffectiveTo = true,
                }
            ),
            CancellationToken.None
        );

        Assert.Equal(DocumentStatuses.Indexed, result.Status);
        Assert.Equal(3, result.TotalChunksIndexed);
        Assert.NotNull(ai.LastMetadataRequest);
        Assert.Equal("2026-06-01", ai.LastMetadataRequest!.EffectiveFrom);
        Assert.Null(ai.LastMetadataRequest.EffectiveTo);
        Assert.True(ai.LastMetadataRequest.ClearEffectiveTo);
        Assert.Null(ai.LastMetadataRequest.Status);
        Assert.Single(logger.Entries);
    }

    [Fact]
    public async Task Maps_ai_404_to_document_not_found()
    {
        var ai = new FakeAiClient
        {
            UpdateError = new HttpRequestException("Not found", null, HttpStatusCode.NotFound),
        };
        var handler = new UpdateCollectionDocumentMetadataHandler(
            new FakeStore(),
            ai,
            new RecordingLogger<UpdateCollectionDocumentMetadataHandler>()
        );

        var ex = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(
                new(
                    DocId,
                    AdminId,
                    new UpdateDocumentMetadataRequest { EffectiveTo = new DateOnly(2026, 12, 31) }
                ),
                CancellationToken.None
            )
        );

        Assert.Equal("DOCUMENT_NOT_FOUND", ex.Code);
        Assert.Equal(ErrorType.NotFound, ex.Type);
    }

    [Fact]
    public async Task Maps_ai_transport_error_to_ai_service_unavailable()
    {
        var ai = new FakeAiClient
        {
            UpdateError = new HttpRequestException(
                "Qdrant unreachable",
                null,
                HttpStatusCode.ServiceUnavailable
            ),
        };
        var handler = new UpdateCollectionDocumentMetadataHandler(
            new FakeStore(),
            ai,
            new RecordingLogger<UpdateCollectionDocumentMetadataHandler>()
        );

        var ex = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(
                new(
                    DocId,
                    AdminId,
                    new UpdateDocumentMetadataRequest { EffectiveTo = new DateOnly(2026, 12, 31) }
                ),
                CancellationToken.None
            )
        );

        Assert.Equal("AI_SERVICE_UNAVAILABLE", ex.Code);
        Assert.Equal(ErrorType.Unavailable, ex.Type);
    }

    [Fact]
    public async Task Maps_ai_timeout_to_ai_service_unavailable()
    {
        var ai = new FakeAiClient { UpdateError = new TaskCanceledException("Timed out") };
        var handler = new UpdateCollectionDocumentMetadataHandler(
            new FakeStore(),
            ai,
            new RecordingLogger<UpdateCollectionDocumentMetadataHandler>()
        );

        var ex = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(
                new(DocId, AdminId, new UpdateDocumentMetadataRequest { ClearEffectiveTo = true }),
                CancellationToken.None
            )
        );

        Assert.Equal("AI_SERVICE_UNAVAILABLE", ex.Code);
        Assert.Equal(ErrorType.Unavailable, ex.Type);
    }

    private static KnowledgeDocument CreateDocument(Guid id) =>
        new()
        {
            Id = id,
            LegalSourceId = Guid.NewGuid(),
            LegalSource = new LegalSource
            {
                Id = Guid.NewGuid(),
                DocumentNumber = "78/2014/TT-BTC",
                DocType = "Thong tu",
                Title = "Tax law",
            },
            VersionNo = 1,
            Source = DocumentSources.ManualUpload,
            FileUrl = $"knowledge/{id}",
            FileHash = id.ToString("N"),
            Status = DocumentStatuses.Indexed,
        };

    private sealed class FakeAiClient : IAiServiceClient
    {
        public int NextMatchedCount { get; set; }
        public Exception? UpdateError { get; set; }
        public Guid? LastDocumentId { get; private set; }
        public AiUpdateMetadataRequestDto? LastMetadataRequest { get; private set; }

        public Task<AiIngestResponseDto> ChunkAndEmbedAsync(
            AiIngestRequestDto req,
            CancellationToken cancellationToken = default
        ) => throw new NotSupportedException();

        public Task<AiDeleteVectorsResponseDto> DeleteDocumentVectorsAsync(
            Guid knowledgeDocumentId,
            CancellationToken cancellationToken = default
        ) => throw new NotSupportedException();

        public Task<AiListCollectionResponseDto> ListCollectionDocumentsAsync(
            CancellationToken cancellationToken = default
        ) => throw new NotSupportedException();

        public Task<AiDocumentChunksResponseDto> GetDocumentChunksAsync(
            Guid knowledgeDocumentId,
            CancellationToken cancellationToken = default
        ) => throw new NotSupportedException();

        public Task<AiUpdateMetadataResponseDto> UpdateDocumentMetadataAsync(
            Guid knowledgeDocumentId,
            AiUpdateMetadataRequestDto req,
            CancellationToken cancellationToken = default
        )
        {
            LastDocumentId = knowledgeDocumentId;
            LastMetadataRequest = req;
            if (UpdateError is not null)
            {
                throw UpdateError;
            }

            return Task.FromResult(
                new AiUpdateMetadataResponseDto
                {
                    Status = "SUCCESS",
                    KnowledgeDocumentId = knowledgeDocumentId.ToString(),
                    MatchedCount = NextMatchedCount,
                }
            );
        }
    }

    private sealed class FakeStore : IKnowledgeDocumentStore
    {
        public KnowledgeDocument? ExistingDocument { get; init; }

        public Task<KnowledgeDocument?> GetDocumentWithSourceAsync(
            Guid documentId,
            CancellationToken cancellationToken = default
        ) =>
            Task.FromResult(
                ExistingDocument is not null && ExistingDocument.Id == documentId
                    ? ExistingDocument
                    : null
            );

        public Task<bool> HasIndexedChunksAsync(
            Guid documentId,
            CancellationToken cancellationToken = default
        ) => throw new NotSupportedException();

        public Task<int> GetMaxIndexRetryAsync(
            int defaultValue,
            CancellationToken cancellationToken = default
        ) => throw new NotSupportedException();

        public Task SaveChangesAsync(CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task ReplaceChunksAndMarkIndexedAsync(
            KnowledgeDocument document,
            IReadOnlyList<KbChunk> newChunks,
            DateTimeOffset indexedAt,
            CancellationToken cancellationToken = default
        ) => throw new NotSupportedException();

        public Task MarkIndexFailedAsync(
            Guid documentId,
            string errorMessage,
            CancellationToken cancellationToken = default
        ) => throw new NotSupportedException();

        public Task ApplyMetadataUpdateAsync(
            KnowledgeDocument document,
            DateOnly? effectiveFrom,
            bool updateEffectiveFrom,
            DateOnly? effectiveTo,
            bool updateEffectiveTo,
            string? status,
            CancellationToken cancellationToken = default
        ) => throw new NotSupportedException();

        public Task DeleteDocumentAsync(
            KnowledgeDocument document,
            CancellationToken cancellationToken = default
        ) => throw new NotSupportedException();
    }

    private sealed class RecordingLogger<T> : ILogger<T>
    {
        public List<(LogLevel Level, string Message)> Entries { get; } = [];

        public IDisposable? BeginScope<TState>(TState state)
            where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(
            LogLevel logLevel,
            EventId eventId,
            TState state,
            Exception? exception,
            Func<TState, Exception?, string> formatter
        ) => Entries.Add((logLevel, formatter(state, exception)));
    }
}
