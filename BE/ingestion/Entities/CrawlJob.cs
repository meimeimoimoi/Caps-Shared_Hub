using System.Text.Json.Nodes;
using Caps.Common.Domain;

namespace Caps.Ingestion.Entities;

/// <summary>One crawl run that looks for new legal documents, started on schedule or by an admin.</summary>
public sealed class CrawlJob
{
    public Guid Id { get; set; } = UuidV7.NewGuid();
    public string TriggerType { get; set; } = default!;
    public Guid? TriggeredBy { get; set; }
    public string Status { get; set; } = "RUNNING";
    public int DocsFound { get; set; }
    public string? Detail { get; set; } // jsonb
    public DateTimeOffset StartedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? FinishedAt { get; set; }

    public ICollection<KnowledgeDocument> KnowledgeDocuments { get; set; } = [];

    /// <summary>Most stage entries kept in detail.progressLog; the worker may revisit a stage per source.</summary>
    public const int MaxProgressLog = 50;

    /// <summary>
    /// Replaces the worker's latest milestone (detail.progress) and records it in detail.progressLog:
    /// one entry per stage run with its start time, so the admin sees how long each step took.
    /// </summary>
    public void ReportProgress(JsonObject progress, DateTimeOffset now)
    {
        JsonObject detail = Detail is null ? [] : JsonNode.Parse(Detail)!.AsObject();
        progress["updatedAt"] = now;
        detail["progress"] = progress;

        var log = detail["progressLog"] as JsonArray ?? [];
        var stage = progress["stage"]?.GetValue<string>();
        var last = log.Count > 0 ? log[^1]!.AsObject() : null;
        var sameStage = last is not null && last["stage"]?.GetValue<string>() == stage;
        var startedAt = sameStage ? last!["startedAt"]!.DeepClone() : JsonValue.Create(now);
        if (sameStage)
            log.RemoveAt(log.Count - 1);
        var entry = progress.DeepClone().AsObject();
        entry["startedAt"] = startedAt;
        log.Add(entry);
        while (log.Count > MaxProgressLog)
            log.RemoveAt(0);
        detail["progressLog"] = log;

        Detail = detail.ToJsonString();
    }

    /// <summary>Ends the run; the result is kept next to the original request in <see cref="Detail"/>.</summary>
    public void Finish(string status, int docsFound, JsonNode? result, DateTimeOffset now)
    {
        JsonObject detail = Detail is null ? [] : JsonNode.Parse(Detail)!.AsObject();
        detail["result"] = result;
        Status = status;
        DocsFound = docsFound;
        Detail = detail.ToJsonString();
        FinishedAt = now;
    }
}
