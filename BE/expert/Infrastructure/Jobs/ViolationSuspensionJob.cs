using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Features.Violations;
using Caps.Expert.Domain.Profiles;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Caps.Expert.Infrastructure.Jobs;

/// <summary>
/// Every hour, suspends the services of experts whose notice at 9 violation points has run out, each expert in
/// its own scope so one failure does not stop the rest.
/// </summary>
public sealed class ViolationSuspensionJob(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<ViolationSuspensionJob> logger
) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1), clock);
        do
        {
            try
            {
                foreach (var profileId in await DueAsync(stoppingToken))
                {
                    await SuspendAsync(profileId, stoppingToken);
                }
            }
            catch (Exception e) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning(
                    e,
                    "Experts due for suspension could not be read; retrying in an hour."
                );
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    private async Task<IReadOnlyList<Guid>> DueAsync(CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var violations = scope.ServiceProvider.GetRequiredService<IExpertViolations>();
        var now = clock.GetUtcNow();
        var points = await violations.PointsAsync(
            null,
            now.AddDays(-ViolationRules.WindowDays),
            ct,
            now.AddDays(-ViolationRules.NoticeDays)
        );
        return [.. points.Where(x => x.Value >= ViolationRules.SuspendAt).Select(x => x.Key)];
    }

    private async Task SuspendAsync(Guid profileId, CancellationToken ct)
    {
        try
        {
            using var scope = scopes.CreateScope();
            var handler = scope.ServiceProvider.GetRequiredService<
                ICommandHandler<SuspendForViolationsCommand>
            >();
            await handler.HandleAsync(new(profileId), ct);
        }
        catch (Exception e) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning(
                e,
                "Expert {ExpertProfileId} could not be suspended; retrying in an hour.",
                profileId
            );
        }
    }
}
