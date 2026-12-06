using Caps.Billing.Application.Features.Payments;
using Caps.Common.Application;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Caps.Billing.Infrastructure.Jobs;

/// <summary>Every 30 seconds, credits recent payments PayOS reports paid but no webhook or poll has confirmed.</summary>
public sealed class PendingPaymentCheckJob(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<PendingPaymentCheckJob> logger
) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(30), clock);
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                using var scope = scopes.CreateScope();
                var handler = scope.ServiceProvider.GetRequiredService<
                    ICommandHandler<CheckPendingPaymentsCommand>
                >();
                await handler.HandleAsync(new(), stoppingToken);
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                logger.LogWarning(e, "Pending payment check failed; retrying at the next tick.");
            }
        }
    }
}
