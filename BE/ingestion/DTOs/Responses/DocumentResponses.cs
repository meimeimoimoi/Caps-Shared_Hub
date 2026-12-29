using System.Linq.Expressions;
using System.Text.Json;
using Caps.Ingestion.Constants;
using Caps.Ingestion.Entities;
using Microsoft.EntityFrameworkCore;

namespace Caps.Ingestion.DTOs.Responses;

/// <summary>The stored original of an uploaded document, ready to stream.</summary>
public sealed record DocumentFile(Stream Content, string ContentType, string FileName);

/// <summary>
/// One document version for the split-screen review: its legal source, metadata and parsed content, shown
/// next to the original.
/// </summary>
/// <param name="ContentJson">Parsed text: preamble, chapters → articles → units, closing, appendices, warnings. Null until an uploaded file is split.</param>
/// <param name="Metadata">For crawled documents, ingest holds the crawler's suggestion for the reviewer.</param>
/// <param name="FileUrl">API path that streams the stored original (uploads only).</param>
/// <param name="SourceUrl">Page of the document on the crawled site; crawled originals are not stored.</param>
/// <param name="ApprovedBy">Admin who approved or rejected this version.</param>
/// <param name="ApprovedByEmail">That admin's email, shown instead of the id; null for decisions made before it was stored.</param>
/// <param name="IndexedAt">When the chunks reached Qdrant; null until indexed.</param>
/// <param name="RetryCount">Index retries so far.</param>
/// <param name="ChunkCount">Chunks stored for this version (kb_chunks).</param>
public sealed record DocumentPreviewResponse(
    Guid Id,
    Guid LegalSourceId,
    string DocumentNumber,
    string DocType,
    string? IssuingAuthority,
    string Title,
    int VersionNo,
    string Source,
    string Status,
    DateOnly? IssuedDate,
    DateOnly? EffectiveFrom,
    DateOnly? EffectiveTo,
    Guid? CrawlJobId,
    Guid? UploadedBy,
    string? RejectionReason,
    Guid? ApprovedBy,
    string? ApprovedByEmail,
    DateTimeOffset? ApprovedAt,
    string? LastError,
    DateTimeOffset CreatedAt,
    JsonElement? Metadata,
    JsonElement? ContentJson,
    string? FileUrl,
    string? SourceUrl,
    DateTimeOffset? IndexedAt,
    int RetryCount,
    int ChunkCount
)
{
    public static DocumentPreviewResponse From(KnowledgeDocument x, int chunkCount)
    {
        var uploaded = x.Source == DocumentSources.ManualUpload;
        return new(
            x.Id,
            x.LegalSourceId,
            x.LegalSource.DocumentNumber,
            x.LegalSource.DocType,
            x.LegalSource.IssuingAuthority,
            x.LegalSource.Title,
            x.VersionNo,
            x.Source,
            x.Status,
            x.IssuedDate,
            x.EffectiveFrom,
            x.EffectiveTo,
            x.CrawlJobId,
            x.UploadedBy,
            x.RejectionReason,
            x.ApprovedBy,
            x.ApprovedByEmail,
            x.ApprovedAt,
            x.LastError,
            x.CreatedAt,
            JsonColumn.Read(x.Metadata),
            JsonColumn.Read(x.ContentJson),
            // Same path through the gateway as KnowledgeDocumentsController.OpenFile
            uploaded ? $"/api/v1/knowledge/documents/{x.Id}/file" : null,
            uploaded || x.FileUrl.Length == 0 ? null : x.FileUrl,
            x.IndexedAt,
            x.RetryCount,
            chunkCount
        );
    }
}

/// <summary>A document version in the review queue, with the legal source it belongs to.</summary>
/// <param name="HasContent">False while an uploaded file waits for the worker to split it into articles.</param>
/// <param name="LastError">Why the worker could not split the file, if it failed.</param>
public sealed record DocumentSummaryResponse(
    Guid Id,
    Guid LegalSourceId,
    string DocumentNumber,
    string DocType,
    string Title,
    int VersionNo,
    string Source,
    string Status,
    DateOnly? IssuedDate,
    DateOnly? EffectiveFrom,
    bool HasContent,
    string? LastError,
    DateTimeOffset CreatedAt,
    bool IsIndirectTndnMatch
)
{
    public static DocumentSummaryResponse From(KnowledgeDocument x, LegalSource source) =>
        new(
            x.Id,
            source.Id,
            source.DocumentNumber,
            source.DocType,
            source.Title,
            x.VersionNo,
            x.Source,
            x.Status,
            x.IssuedDate,
            x.EffectiveFrom,
            x.ContentJson != null,
            x.LastError,
            x.CreatedAt,
            DocumentHasIndirectTopic(x.Metadata)
        );

    private static bool DocumentHasIndirectTopic(string metadata)
    {
        using var json = JsonDocument.Parse(metadata);
        return json.RootElement.TryGetProperty("scope", out var scope)
            && scope.ValueKind == JsonValueKind.Object
            && scope.TryGetProperty("classification", out var topic)
            && topic.ValueKind == JsonValueKind.String
            && topic.ValueEquals("RELATED");
    }

    /// <summary>EF projection for list queries, so the (large) content JSON is not loaded.</summary>
    public static readonly Expression<Func<KnowledgeDocument, DocumentSummaryResponse>> Projection =
        x =>
            new(
                x.Id,
                x.LegalSourceId,
                x.LegalSource.DocumentNumber,
                x.LegalSource.DocType,
                x.LegalSource.Title,
                x.VersionNo,
                x.Source,
                x.Status,
                x.IssuedDate,
                x.EffectiveFrom,
                x.ContentJson != null,
                x.LastError,
                x.CreatedAt,
                EF.Functions.JsonContains(x.Metadata, """{"scope":{"classification":"RELATED"}}""")
            );
}

/// <summary>A document found in the AI vector collection; Status is null when no version row has its id.</summary>
public sealed record CollectionDocumentResponse(
    string KnowledgeDocumentId,
    string? DocumentNumber,
    string? Title,
    int ChunkCount,
    string? Status
);
