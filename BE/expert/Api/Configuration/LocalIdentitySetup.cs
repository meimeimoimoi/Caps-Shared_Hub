using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Infrastructure.Persistence;
using Caps.Expert.Infrastructure.Storage;

namespace Caps.Expert.Api.Configuration;

internal static class LocalIdentitySetup
{
    internal static void ConfigureLocalIdentity(this WebApplicationBuilder builder)
    {
        if (
            builder.Environment.IsDevelopment()
            && builder.Configuration.GetValue<bool>("Fix06:Enabled")
            && builder.Configuration.GetValue<Guid>("Fix06:FixtureId") != Guid.Empty
            && builder.Configuration.GetValue<bool>("Fix06:Identity")
        )
        {
            builder.Services.AddScoped<ILocalIdentityVault, LocalIdentityVault>();
            if (builder.Configuration.GetValue<bool>("Fix06:RunMaintenance"))
            {
                builder.Services.AddScoped<LocalEvidenceMaintenance>();
            }
            builder.Services.AddHostedService<IdentityWorker>();
        }
    }

    private sealed class IdentityWorker(
        IServiceScopeFactory scopes,
        TimeProvider clock,
        LocalFixturePolicy policy,
        ILogger<IdentityWorker> logger
    ) : BackgroundService
    {
        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                try
                {
                    await using var scope = scopes.CreateAsyncScope();
                    await scope
                        .ServiceProvider.GetRequiredService<ILocalIdentityVault>()
                        .SweepAsync(stoppingToken);
                    if (
                        scope.ServiceProvider.GetService<LocalEvidenceMaintenance>() is { } evidence
                    )
                    {
                        await evidence.SweepAsync(stoppingToken);
                    }
                }
                catch (Exception e) when (!stoppingToken.IsCancellationRequested)
                {
                    logger.LogWarning("Local identity sweep failed ({Type})", e.GetType().Name);
                }
                await Task.Delay(
                    TimeSpan.FromMinutes(policy.Get("sweep", 5, 1, 15)),
                    clock,
                    stoppingToken
                );
            }
        }
    }
}
