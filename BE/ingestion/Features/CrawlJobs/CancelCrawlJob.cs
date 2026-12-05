using System.Text.Json.Nodes;
using Caps.Common.Application;
using Caps.Ingestion.Constants;
using Caps.Ingestion.Data;
using Caps.Ingestion.DTOs.Responses;
using Caps.Ingestion.Realtime;
using Microsoft.EntityFrameworkCore;

namespace Caps.Ingestion.Features.CrawlJobs;

/// <summary>An admin stops a RUNNING crawl job.</summary>
public sealed record CancelCrawlJobCommand(Guid CrawlJobId, Guid UserId);

/// <summary>
/// Marks a RUNNING job FAILED with a cancel note. The worker learns it on its next progress
/// report (409 CRAWL_JOB_NOT_RUNNING) and stops; anything it sends afterwards is rejected.
/// </summary>
public sealed class CancelCrawlJobHandler(
    IngestionDbContext db,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    ICrawlJobNotifier notifier
) : ICommandHandler<CancelCrawlJobCommand, CrawlJobResponse>
{
    public const string CancelledError = "Đã hủy bởi quản trị viên.";

    public async Task<CrawlJobResponse> HandleAsync(
        CancelCrawlJobCommand command,
        CancellationToken ct
    )
    {
        var job =
            await db.CrawlJobs.FirstOrDefaultAsync(x => x.Id == command.CrawlJobId, ct)
            ?? throw IngestionErrors.CrawlJobNotFound();
        if (job.Status != CrawlJobStatuses.Running)
            throw IngestionErrors.CrawlJobNotRunning();
        var result = new JsonObject
        {
            ["error"] = CancelledError,
            ["cancelledBy"] = command.UserId.ToString(),
        };
        job.Finish(CrawlJobStatuses.Failed, 0, result, clock.GetUtcNow());
        await unitOfWork.SaveChangesAsync(ct);
        var response = CrawlJobResponse.From(job);
        await notifier.JobUpdatedAsync(response, ct);
        return response;
    }
}
