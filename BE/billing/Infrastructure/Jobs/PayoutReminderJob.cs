using Caps.Billing.Application.Features.Payouts;
using Caps.Billing.Infrastructure.Persistence;
using Caps.Common.Application;
using Caps.Contracts;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Caps.Billing.Infrastructure.Jobs;

/// <summary>Sends the payout reminders once a day, on the first check after 08:00 Vietnam time.</summary>
public sealed class PayoutReminderJob(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    ILogger<PayoutReminderJob> logger
) : BackgroundService
{
    private const int SendHour = 8;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // The day's reminders leave rows in the outbox, so a restart does not send them again
        // ponytail: two billing instances checking at the same moment could both send; run one, or lock if scaled out
        DateOnly? sentOn = null;
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(10), clock);
        do
        {
            var local = clock.GetUtcNow().ToOffset(TimeSpan.FromHours(7));
            var today = DateOnly.FromDateTime(local.DateTime);
            if (local.Hour < SendHour || sentOn == today)
            {
                continue;
            }
            try
            {
                using var scope = scopes.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<BillingDbContext>();
                var startOfDay = new DateTimeOffset(local.Date, local.Offset).ToUniversalTime();
                if (!await SentSinceAsync(db, startOfDay, stoppingToken))
                {
                    var handler = scope.ServiceProvider.GetRequiredService<
                        ICommandHandler<SendPayoutRemindersCommand>
                    >();
                    await handler.HandleAsync(new(), stoppingToken);
                }
                sentOn = today;
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                logger.LogWarning(e, "Payout reminders failed; retrying at the next check.");
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    // Only the type and time survive publishing (the payload is cleared), so look for the day's summary row
    private static Task<bool> SentSinceAsync(
        BillingDbContext db,
        DateTimeOffset since,
        CancellationToken ct
    ) =>
        db.NotificationOutbox.AnyAsync(
            x => x.MessageType == nameof(PayoutDigestEvent) && x.CreatedAt >= since,
            ct
        );
}
