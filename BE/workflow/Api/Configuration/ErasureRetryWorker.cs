using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions.Documents;

namespace Caps.Workflow.Api.Configuration;

internal sealed class ErasureRetryWorker(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<ErasureRetryWorker> logger
) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1), clock);
        while (await timer.WaitForNextTickAsync(ct))
        {
            try
            {
                await using var batch = scopes.CreateAsyncScope();
                var service = batch.ServiceProvider.GetRequiredService<IBusinessErasure>();
                foreach (var id in await service.DueRetriesAsync(ct))
                {
                    try
                    {
                        await using var scope = scopes.CreateAsyncScope();
                        var erasure = scope.ServiceProvider.GetRequiredService<IBusinessErasure>();
                        var request = await erasure.RetryScheduledAsync(id, ct);
                        if (request != null && scope.ServiceProvider.GetService<IRealtimeNotifier>() is { } notifier)
                        {
                            await notifier.ChangedAsync(
                                "privacy.erasure",
                                [request.OwnerId],
                                [Permission.ExpertApprove, Permission.DisputeResolve],
                                ct
                            );
                        }
                    }
                    catch (Exception error) when (!ct.IsCancellationRequested)
                    {
                        logger.LogError("Erasure retry failed ({ErrorType})", error.GetType().Name);
                    }
                }
            }
            catch (Exception error) when (!ct.IsCancellationRequested)
            {
                logger.LogError("Erasure queue unavailable ({ErrorType})", error.GetType().Name);
            }
        }
    }
}
