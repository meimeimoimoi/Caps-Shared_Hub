using Caps.Auth.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Caps.Auth.Infrastructure.Security;

/// <summary>Retries committed session revocations independently of RabbitMQ and email publishing.</summary>
public sealed class SessionRevocationPublisher(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<SessionRevocationPublisher> logger
) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = scopes.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<AuthDbContext>();
                var dispatcher =
                    scope.ServiceProvider.GetRequiredService<SessionRevocationDispatcher>();
                await using var transaction = await db.Database.BeginTransactionAsync(
                    stoppingToken
                );
                var entries = await db
                    .SessionRevocations.FromSqlRaw(
                        "SELECT * FROM identity.session_revocation_outbox WHERE delivered_at IS NULL ORDER BY created_at LIMIT 20 FOR UPDATE SKIP LOCKED"
                    )
                    .ToListAsync(stoppingToken);
                foreach (var entry in entries)
                {
                    if (await dispatcher.DeliverAsync(entry, stoppingToken))
                        entry.DeliveredAt = clock.GetUtcNow();
                }
                await db.SaveChangesAsync(stoppingToken);
                await transaction.CommitAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception error)
            {
                logger.LogWarning(error, "Session revocations remain pending; retrying.");
            }
            await Task.Delay(TimeSpan.FromSeconds(2), stoppingToken);
        }
    }
}
