using Caps.Billing.Infrastructure.Messaging;
using Caps.Common.Messaging;

namespace Caps.Billing.Api.Configuration;

/// <summary>Publishes outbox messages (payout notices to experts) to RabbitMQ for the notification service.</summary>
public static class BillingNotificationSetup
{
    /// <summary>The outbox publisher; it may be switched off only in Development (messages then stay queued).</summary>
    public static IServiceCollection AddBillingNotifications(
        this IServiceCollection services,
        IConfiguration config,
        IHostEnvironment env
    )
    {
        if (config.GetValue("Billing:NotificationPublisherEnabled", true))
        {
            // Also consumes account suspensions from auth to hold the expert's unsent payouts, and case steps from
            // workflow to record where a settled case's money came from
            services.AddCapsMessaging(
                config,
                x =>
                {
                    x.AddConsumer<HoldPayoutsOnAccountSuspendedConsumer>();
                    x.AddConsumer<LabelSettlementOnCaseStatusChangedConsumer>();
                }
            );
            services.AddHostedService<BillingNotificationPublisher>();
        }
        else if (!env.IsDevelopment())
        {
            throw new InvalidOperationException(
                "Notification publishing may only be disabled in Development."
            );
        }
        return services;
    }
}
