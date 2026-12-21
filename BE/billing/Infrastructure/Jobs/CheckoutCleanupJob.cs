using Caps.Billing.Domain;
using Caps.Billing.Infrastructure.Persistence;
using Caps.Common.Application;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Caps.Billing.Infrastructure.Jobs;

public sealed class CheckoutCleanupJob(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<CheckoutCleanupJob> logger,
    LocalFixturePolicy? policy = null
) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            var interval = TimeSpan.FromMinutes(policy?.Get("checkout", 5, 1, 15) ?? 5);
            await Task.Delay(interval, clock, stoppingToken);
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<BillingDbContext>();
                var now = clock.GetUtcNow();
                // Preserve payment state for late webhook reconciliation.
                await db
                    .PaymentTransactions.Where(p =>
                        p.CheckoutUrl != null
                        && (
                            p.Status != PaymentStatus.Pending
                            || p.CheckoutExpiresAt == null
                            || p.CheckoutExpiresAt <= now
                        )
                    )
                    .ExecuteUpdateAsync(
                        update => update.SetProperty(p => p.CheckoutUrl, (string?)null),
                        stoppingToken
                    );
                if (scope.ServiceProvider.GetService<LocalFinancialReview>() is { } review)
                    await review.SweepAsync(stoppingToken);
            }
            catch (Exception error) when (error is not OperationCanceledException)
            {
                logger.LogWarning("Checkout cleanup failed ({ErrorType})", error.GetType().Name);
            }
        }
    }
}
