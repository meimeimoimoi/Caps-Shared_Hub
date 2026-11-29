using Caps.Common.Application;
using Caps.Ingestion.Data;
using Caps.Ingestion.DTOs.Responses;
using Microsoft.EntityFrameworkCore;

namespace Caps.Ingestion.Features.CrawlKeywords;

/// <summary>A Knowledge Admin goes back to the built-in keyword set.</summary>
public sealed record ResetKeywordSetCommand;

/// <summary>
/// Deletes the saved set from system_config, so <see cref="KeywordSets.Default"/> is used again.
/// Harmless when nothing was saved.
/// </summary>
public sealed class ResetKeywordSetHandler(IngestionDbContext db, IUnitOfWork unitOfWork)
    : ICommandHandler<ResetKeywordSetCommand, KeywordSetResponse>
{
    public async Task<KeywordSetResponse> HandleAsync(
        ResetKeywordSetCommand command,
        CancellationToken ct
    )
    {
        var row = await db.SystemConfigs.FirstOrDefaultAsync(
            x => x.Key == KeywordSets.ConfigKey,
            ct
        );
        if (row is not null)
        {
            db.SystemConfigs.Remove(row);
            await unitOfWork.SaveChangesAsync(ct);
        }
        return KeywordSetResponse.From(KeywordSets.Default, null);
    }
}
