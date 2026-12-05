using System.Text.Json.Nodes;
using Caps.Common.Application;
using Caps.Ingestion.Constants;
using Caps.Ingestion.Data;
using Microsoft.EntityFrameworkCore;

namespace Caps.Ingestion.Features.Documents;

/// <summary>A Knowledge Admin ticks one parsed unit (article title, clause or point) off the review checklist.</summary>
public sealed record MarkUnitReviewedCommand(Guid DocumentId, string UnitId);

/// <summary>
/// Sets reviewed = true on the unit inside content_json, so the checklist survives reloads and is shared by
/// admins. Parsing the file again replaces content_json, which starts the checklist over.
/// </summary>
public sealed class MarkUnitReviewedHandler(IngestionDbContext db, IUnitOfWork unitOfWork)
    : ICommandHandler<MarkUnitReviewedCommand>
{
    public async Task HandleAsync(MarkUnitReviewedCommand command, CancellationToken ct)
    {
        var document =
            await db.KnowledgeDocuments.FirstOrDefaultAsync(x => x.Id == command.DocumentId, ct)
            ?? throw IngestionErrors.DocumentNotFound();
        if (document.Status != DocumentStatuses.Pending)
            throw IngestionErrors.DocumentNotPending();
        // shortcut: read-modify-write, so two admins ticking the same document at the same instant can lose a
        // tick; move to a jsonb update or a review table if documents get reviewed by several admins at once.
        document.ContentJson =
            ReviewedUnits.Mark(document.ContentJson, command.UnitId)
            ?? throw IngestionErrors.UnitNotFound();
        await unitOfWork.SaveChangesAsync(ct);
    }
}

/// <summary>A Knowledge Admin ticks several units at once (a whole article or document).</summary>
public sealed record MarkUnitsReviewedCommand(Guid DocumentId, IReadOnlyList<string> UnitIds);

/// <summary>
/// Same as <see cref="MarkUnitReviewedHandler"/> for a list, in one read and one save, so a long document
/// is ticked off without one request per unit. All or nothing: one unknown id rejects the whole list.
/// </summary>
public sealed class MarkUnitsReviewedHandler(IngestionDbContext db, IUnitOfWork unitOfWork)
    : ICommandHandler<MarkUnitsReviewedCommand>
{
    public async Task HandleAsync(MarkUnitsReviewedCommand command, CancellationToken ct)
    {
        var document =
            await db.KnowledgeDocuments.FirstOrDefaultAsync(x => x.Id == command.DocumentId, ct)
            ?? throw IngestionErrors.DocumentNotFound();
        if (document.Status != DocumentStatuses.Pending)
            throw IngestionErrors.DocumentNotPending();
        document.ContentJson =
            ReviewedUnits.MarkAll(document.ContentJson, command.UnitIds)
            ?? throw IngestionErrors.UnitNotFound();
        await unitOfWork.SaveChangesAsync(ct);
    }
}

/// <summary>Finds units in content_json (chapters → articles → units) by id.</summary>
public static class ReviewedUnits
{
    /// <summary>The content with the unit marked reviewed, or null when there is no such unit.</summary>
    public static string? Mark(string? contentJson, string unitId) =>
        MarkAll(contentJson, [unitId]);

    /// <summary>The content with every listed unit marked reviewed, or null when any id is unknown.</summary>
    public static string? MarkAll(string? contentJson, IReadOnlyCollection<string> unitIds)
    {
        if (
            unitIds.Count == 0
            || contentJson is null
            || JsonNode.Parse(contentJson) is not JsonObject root
        )
        {
            return null;
        }
        var wanted = unitIds.ToHashSet();
        var units = (root["chapters"] as JsonArray ?? [])
            .SelectMany(c => c?["articles"] as JsonArray ?? [])
            .SelectMany(a => a?["units"] as JsonArray ?? [])
            .OfType<JsonObject>()
            .Where(u => wanted.Contains(u["id"]?.ToString() ?? ""))
            .ToList();
        if (units.Select(u => u["id"]!.ToString()).Distinct().Count() != wanted.Count)
            return null;
        foreach (var unit in units)
            unit["reviewed"] = true;
        return root.ToJsonString();
    }
}
