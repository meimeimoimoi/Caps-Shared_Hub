using System.Text.Json;
using Caps.Common.Application;
using Caps.Ingestion.Data;
using Caps.Ingestion.DTOs.Responses;
using Caps.Ingestion.Entities;
using Microsoft.EntityFrameworkCore;

namespace Caps.Ingestion.Features.CrawlKeywords;

/// <summary>A Knowledge Admin replaces the keyword set.</summary>
public sealed record SaveKeywordSetCommand(Guid UserId, KeywordSet Set);

/// <summary>
/// Normalizes the set and stores it under system_config CRAWL_KEYWORD_SET. A crawl already running keeps the
/// set it was started with (sent in its message); the next full crawl uses the new one.
/// </summary>
public sealed class SaveKeywordSetHandler(
    IngestionDbContext db,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<SaveKeywordSetCommand, KeywordSetResponse>
{
    public async Task<KeywordSetResponse> HandleAsync(
        SaveKeywordSetCommand command,
        CancellationToken ct
    )
    {
        var set = KeywordSets.Normalize(command.Set);
        var row = await db.SystemConfigs.FirstOrDefaultAsync(
            x => x.Key == KeywordSets.ConfigKey,
            ct
        );
        if (row is null)
        {
            row = new SystemConfig
            {
                Key = KeywordSets.ConfigKey,
                Description = "Keyword set of a full crawl (Knowledge Admin > Nguồn thu thập).",
            };
            db.SystemConfigs.Add(row);
        }
        row.Value = JsonSerializer.Serialize(set, KeywordSets.Json);
        row.UpdatedBy = command.UserId;
        row.UpdatedAt = clock.GetUtcNow();
        await unitOfWork.SaveChangesAsync(ct);
        return KeywordSetResponse.From(set, row);
    }
}
