namespace Caps.Notification.Features.AuditLogs;

internal sealed class SensitiveAuditRetentionWorker(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<SensitiveAuditRetentionWorker> logger
) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1), clock);
        do
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var policy = scope.ServiceProvider.GetRequiredService<SensitiveAuditPolicy>();
                var deleted = await policy.PurgeAsync(stoppingToken);
                if (deleted > 0)
                {
                    logger.LogInformation(
                        "Removed {Count} expired sensitive access records.",
                        deleted
                    );
                }
            }
            catch (Exception error) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogError(
                    "Sensitive audit retention failed ({FailureType}).",
                    error.GetType().Name
                );
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}
