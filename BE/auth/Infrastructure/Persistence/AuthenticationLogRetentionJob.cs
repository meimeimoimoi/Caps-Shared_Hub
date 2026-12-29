using Caps.Auth.Domain.Sessions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Caps.Auth.Infrastructure.Persistence;

/// <summary>
/// Every 24 hours, erases authentication log entries older than 12 calendar months, except those of an account
/// with an active hold. One statement: if the hold check cannot run, nothing is erased and the next pass retries.
/// </summary>
public sealed class AuthenticationLogRetentionJob(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<AuthenticationLogRetentionJob> logger
) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(24), clock);
        do
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<AuthDbContext>();
                var erased = await EraseDueAsync(db, clock.GetUtcNow(), stoppingToken);
                if (erased > 0)
                    logger.LogInformation("Erased {Count} authentication log entries.", erased);
            }
            catch (Exception e) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning(
                    "Authentication log could not be swept ({Type}); retrying in 24 hours.",
                    e.GetType().Name
                );
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    /// <summary>Erases the due entries and returns how many were erased.</summary>
    public static Task<int> EraseDueAsync(
        AuthDbContext db,
        DateTimeOffset now,
        CancellationToken ct
    )
    {
        var cutoff = AuthenticationLog.ErasureCutoff(now);
        return db
            .AuthenticationLogs.Where(x =>
                x.OccurredAt <= cutoff
                && !db.AuthenticationLogHolds.Any(h => h.UserId == x.UserId && h.ReleasedAt == null)
            )
            .ExecuteDeleteAsync(ct);
    }
}
