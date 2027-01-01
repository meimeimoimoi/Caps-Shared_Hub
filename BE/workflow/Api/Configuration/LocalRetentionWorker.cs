using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Infrastructure.Persistence;

namespace Caps.Workflow.Api.Configuration;

internal sealed class LocalRetentionWorker(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<LocalRetentionWorker> logger,
    IConfiguration configuration
) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var shared = configuration.GetValue<bool>("Fix06:LocalPolicyEnabled");
        var interval = shared ? TimeSpan.FromHours(1) : TimeSpan.FromMinutes(1);
        using var timer = new PeriodicTimer(interval, clock);
        var runNow = shared;
        while (runNow || await timer.WaitForNextTickAsync(stoppingToken))
        {
            runNow = false;
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                if (shared)
                {
                    await scope.ServiceProvider.GetRequiredService<LocalRetention>().SweepSharedAsync(stoppingToken);
                }
                else
                {
                    await scope.ServiceProvider.GetRequiredService<ILocalRetention>().SweepAsync(stoppingToken);
                }
            }
            catch (Exception error) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogError("Local retention failed ({ErrorType})", error.GetType().Name);
            }
        }
    }
}
