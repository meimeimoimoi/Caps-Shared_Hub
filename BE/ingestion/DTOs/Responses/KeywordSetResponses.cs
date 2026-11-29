using Caps.Ingestion.Entities;
using Caps.Ingestion.Features.CrawlKeywords;

namespace Caps.Ingestion.DTOs.Responses;

/// <summary>The keyword set of a full crawl.</summary>
/// <param name="IsDefault">True until an admin saves a set: the built-in default is shown.</param>
/// <param name="SearchCount">Searches a full crawl runs (terms of enabled groups + seed numbers).</param>
public sealed record KeywordSetResponse(
    KeywordSet Set,
    bool IsDefault,
    int SearchCount,
    DateTimeOffset? UpdatedAt,
    Guid? UpdatedBy
)
{
    public static KeywordSetResponse From(KeywordSet set, SystemConfig? row) =>
        new(set, row is null, KeywordSets.SearchCount(set), row?.UpdatedAt, row?.UpdatedBy);
}
