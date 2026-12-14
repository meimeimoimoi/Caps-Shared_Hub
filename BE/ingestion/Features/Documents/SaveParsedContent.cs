using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Caps.Common.Application;
using Caps.Ingestion.Constants;
using Caps.Ingestion.Data;
using Caps.Ingestion.Entities;
using Caps.Ingestion.Features.CrawlKeywords;
using Microsoft.EntityFrameworkCore;

namespace Caps.Ingestion.Features.Documents;

/// <summary>The worker's result for an uploaded file: the parsed content, or why it could not be split.</summary>
public sealed record SaveParsedContentCommand(Guid DocumentId, string? ContentJson, string? Error);

/// <summary>
/// Stores the parsed content of a PENDING document (clearing an earlier error) or records the error.
/// A decided document keeps the content its reviewer saw. Content that never mentions the requireAny terms of
/// the keyword group its title matched is flagged in metadata.scope for the reviewer; it is not rejected.
/// </summary>
public sealed class SaveParsedContentHandler(IngestionDbContext db, IUnitOfWork unitOfWork)
    : ICommandHandler<SaveParsedContentCommand>
{
    public async Task HandleAsync(SaveParsedContentCommand command, CancellationToken ct)
    {
        if ((command.ContentJson is null) == (command.Error is null))
            throw IngestionErrors.InvalidParseResult();
        var document =
            await db
                .KnowledgeDocuments.Include(x => x.LegalSource)
                .FirstOrDefaultAsync(x => x.Id == command.DocumentId, ct)
            ?? throw IngestionErrors.DocumentNotFound();
        if (document.Status != DocumentStatuses.Pending)
            throw IngestionErrors.DocumentNotPending();
        if (command.ContentJson != null)
        {
            document.ContentJson = command.ContentJson;
            document.Metadata = await MarkScopeAsync(document, command.ContentJson, ct);
        }
        document.LastError = command.Error;
        await unitOfWork.SaveChangesAsync(ct);
    }

    /// <summary>Sets or clears metadata.scope = { missingAny } for the new content (a reprocess can fix it).</summary>
    private async Task<string> MarkScopeAsync(
        KnowledgeDocument document,
        string contentJson,
        CancellationToken ct
    )
    {
        var (keywords, _) = await KeywordSets.LoadAsync(db, ct);
        var missing = KeywordSets.MissingTopicTerms(
            keywords,
            document.LegalSource.Title,
            document.LegalSource.DocumentNumber,
            TextOf(contentJson)
        );
        var root = JsonNode.Parse(document.Metadata) as JsonObject ?? [];
        if (missing.Count == 0)
        {
            root.Remove("scope");
        }
        else
        {
            root["scope"] = new JsonObject
            {
                ["missingAny"] = new JsonArray([.. missing.Select(x => JsonValue.Create(x))]),
            };
        }
        return root.ToJsonString();
    }

    /// <summary>Every string in the content (unit texts, titles…); the JSON may escape Vietnamese as \uXXXX.</summary>
    private static string TextOf(string contentJson)
    {
        var text = new StringBuilder();
        void Walk(JsonElement e)
        {
            switch (e.ValueKind)
            {
                case JsonValueKind.Object:
                    foreach (var p in e.EnumerateObject())
                        Walk(p.Value);
                    break;
                case JsonValueKind.Array:
                    foreach (var item in e.EnumerateArray())
                        Walk(item);
                    break;
                case JsonValueKind.String:
                    text.Append(e.GetString()).Append(' ');
                    break;
            }
        }
        using var doc = JsonDocument.Parse(contentJson);
        Walk(doc.RootElement);
        return text.ToString();
    }
}
