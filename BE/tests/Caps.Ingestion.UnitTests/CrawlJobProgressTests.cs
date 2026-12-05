using System.Text.Json.Nodes;
using Caps.Ingestion.Entities;

namespace Caps.Ingestion.UnitTests;

public sealed class CrawlJobProgressTests
{
    private static readonly DateTimeOffset At = new(2026, 11, 29, 9, 0, 0, TimeSpan.Zero);

    private static JsonObject Milestone(string stage, int done, int? total = null) =>
        new()
        {
            ["stage"] = stage,
            ["done"] = done,
            ["total"] = total,
        };

    private static JsonArray Log(CrawlJob job) =>
        JsonNode.Parse(job.Detail!)!["progressLog"]!.AsArray();

    [Fact]
    public void Same_stage_updates_its_entry_and_keeps_the_start_time()
    {
        var job = new CrawlJob { TriggerType = "MANUAL" };

        job.ReportProgress(Milestone("DETAILS", 1, 10), At);
        job.ReportProgress(Milestone("DETAILS", 5, 10), At.AddSeconds(30));

        var entry = Assert.Single(Log(job))!;
        Assert.Equal(5, entry["done"]!.GetValue<int>());
        Assert.Equal(At, entry["startedAt"]!.GetValue<DateTimeOffset>());
        Assert.Equal(At.AddSeconds(30), entry["updatedAt"]!.GetValue<DateTimeOffset>());
    }

    [Fact]
    public void New_stage_appends_an_entry_and_latest_milestone_is_replaced()
    {
        var job = new CrawlJob { TriggerType = "MANUAL" };

        job.ReportProgress(Milestone("SEARCHING", 4, 4), At);
        job.ReportProgress(Milestone("DETAILS", 0, 3), At.AddMinutes(1));

        Assert.Equal(
            ["SEARCHING", "DETAILS"],
            Log(job).Select(e => e!["stage"]!.GetValue<string>())
        );
        var progress = JsonNode.Parse(job.Detail!)!["progress"]!;
        Assert.Equal("DETAILS", progress["stage"]!.GetValue<string>());
    }

    [Fact]
    public void Log_keeps_only_the_newest_entries()
    {
        var job = new CrawlJob { TriggerType = "MANUAL" };

        for (var i = 0; i < CrawlJob.MaxProgressLog + 5; i++)
        {
            job.ReportProgress(
                Milestone(i % 2 == 0 ? "DETAILS" : "RELATIONS", i),
                At.AddSeconds(i)
            );
        }

        var log = Log(job);
        Assert.Equal(CrawlJob.MaxProgressLog, log.Count);
        Assert.Equal(CrawlJob.MaxProgressLog + 4, log[^1]!["done"]!.GetValue<int>());
    }
}
