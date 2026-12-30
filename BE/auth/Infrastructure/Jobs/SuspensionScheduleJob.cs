using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Application.DTOs.Responses;
using Caps.Auth.Application.Features.Users;
using Caps.Common.Application;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Caps.Auth.Infrastructure.Jobs;

/// <summary>
/// Every hour, locks the accounts whose announced lock is due, through the same handler as an immediate lock and
/// on behalf of the admin who announced it; each account in its own scope so one failure does not stop the rest.
/// </summary>
public sealed class SuspensionScheduleJob(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<SuspensionScheduleJob> logger
) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1), clock);
        do
        {
            try
            {
                Guid[] due;
                using (var scope = scopes.CreateScope())
                {
                    due = await scope
                        .ServiceProvider.GetRequiredService<IUserRepository>()
                        .ListDueSuspensionsAsync(clock.GetUtcNow(), stoppingToken);
                }
                foreach (var userId in due)
                {
                    await LockAsync(userId, stoppingToken);
                }
            }
            catch (Exception e) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning(e, "Announced locks could not be read; retrying in an hour.");
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    private async Task LockAsync(Guid userId, CancellationToken ct)
    {
        try
        {
            using var scope = scopes.CreateScope();
            var user = await scope
                .ServiceProvider.GetRequiredService<IUserRepository>()
                .FindAsync(userId, ct);
            if (user?.SuspendedBy is not { } admin)
            {
                return;
            }
            var handler = scope.ServiceProvider.GetRequiredService<
                ICommandHandler<SuspendUserCommand, ManagedUserResponse>
            >();
            await handler.HandleAsync(new(admin, userId, user.SuspendedReason), ct);
        }
        catch (Exception e) when (!ct.IsCancellationRequested)
        {
            // ponytail: an account closed meanwhile fails every hour with a warning; clear its schedule if that happens
            logger.LogWarning(
                e,
                "Account {UserId} could not be locked; retrying in an hour.",
                userId
            );
        }
    }
}
