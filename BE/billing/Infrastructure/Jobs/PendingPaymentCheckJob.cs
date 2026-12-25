using Caps.Billing.Application.Features.Payments;
using Caps.Common.Application;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Caps.Billing.Infrastructure.Jobs;

/// <summary>
/// Every 30 seconds, credits recent payments PayOS reports paid but no webhook or poll has confirmed; every hour,
/// also asks about closed ones, as the client may still have paid an old QR code.
/// </summary>
public sealed class PendingPaymentCheckJob(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<PendingPaymentCheckJob> logger
) : BackgroundService
{
    private const int TicksPerHour = 120;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(30), clock);
        for (var tick = 0; await timer.WaitForNextTickAsync(stoppingToken); tick++)
        {
            try
            {
                using var scope = scopes.CreateScope();
                var handler = scope.ServiceProvider.GetRequiredService<
                    ICommandHandler<CheckPendingPaymentsCommand>
                >();
                await handler.HandleAsync(new(), stoppingToken);
                if (tick % TicksPerHour == 0)
                    await handler.HandleAsync(new(Closed: true), stoppingToken);
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                logger.LogWarning(e, "Pending payment check failed; retrying at the next tick.");
            }
        }
    }
}
