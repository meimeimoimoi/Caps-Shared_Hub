using System.ComponentModel.DataAnnotations;
using Caps.Ingestion.Features.CrawlJobs;

namespace Caps.Ingestion.DTOs.Requests;

/// <summary>Starts a manual crawl of vbpl (vbpl.vn) and/or mof (vbpq.mof.gov.vn).</summary>
/// <param name="TopN">Newest documents per document type; the crawler default (3) when omitted.</param>
/// <param name="All">Crawl every matching result (slow, for the first load); TopN is then ignored.</param>
/// <param name="KeywordSet">Search every keyword of the saved keyword set (all results); TopN and All are ignored.</param>
public sealed record TriggerCrawlRequest(
    [Required, MinLength(1), MaxLength(2)] string[] Sources,
    [Range(1, 50)] int? TopN,
    bool All = false,
    bool KeywordSet = false
)
{
    public TriggerCrawlCommand ToCommand(Guid userId) =>
        new(userId, Sources, TopN, All, KeywordSet);
}

/// <summary>Fetch only the documents explicitly selected in the VBPL search dialog.</summary>
public sealed record CrawlVbplSelectionRequest(string[] VbplDocumentIds)
{
    public TriggerCrawlCommand ToCommand(Guid userId)
    {
        if (
            VbplDocumentIds is not { Length: > 0 and <= 50 }
            || VbplDocumentIds.Any(id =>
                id is not { Length: > 0 and <= 64 }
                || id.Any(c => !char.IsAsciiLetterOrDigit(c) && c != '-')
            )
        )
        {
            throw IngestionErrors.InvalidVbplSelection();
        }

        return new(
            userId,
            ["vbpl"],
            null,
            false,
            VbplDocumentIds: VbplDocumentIds.Distinct().ToArray()
        );
    }
}
