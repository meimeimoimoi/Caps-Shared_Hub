using Caps.Workflow.Application.Abstractions.Documents;

namespace Caps.Workflow.Api.Configuration;

internal sealed class LocalRetentionWorker(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<LocalRetentionWorker> logger
) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1), clock);
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                await scope
                    .ServiceProvider.GetRequiredService<ILocalRetention>()
                    .SweepAsync(stoppingToken);
            }
            catch (Exception error) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogError("Local retention failed ({ErrorType})", error.GetType().Name);
            }
        }
    }
}
