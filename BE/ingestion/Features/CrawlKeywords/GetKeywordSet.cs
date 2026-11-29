using Caps.Common.Application;
using Caps.Ingestion.Data;
using Caps.Ingestion.DTOs.Responses;

namespace Caps.Ingestion.Features.CrawlKeywords;

/// <summary>The keyword set shown in the editor and used by a full crawl.</summary>
public sealed record GetKeywordSetQuery;

/// <summary>Returns the saved set, or the built-in default (isDefault = true) when none was saved.</summary>
public sealed class GetKeywordSetHandler(IngestionDbContext db)
    : IQueryHandler<GetKeywordSetQuery, KeywordSetResponse>
{
    public async Task<KeywordSetResponse> HandleAsync(
        GetKeywordSetQuery query,
        CancellationToken ct
    )
    {
        var (set, row) = await KeywordSets.LoadAsync(db, ct);
        return KeywordSetResponse.From(set, row);
    }
}
