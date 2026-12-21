using MassTransit;

namespace Caps.Notification.Features.Accounts;

/// <summary>Retries temporary persistence and SMTP failures for recovery alerts.</summary>
public sealed class StaffPasskeyRecoveryNoticeDefinition
    : ConsumerDefinition<StaffPasskeyRecoveryNoticeConsumer>
{
    protected override void ConfigureConsumer(
        IReceiveEndpointConfigurator endpointConfigurator,
        IConsumerConfigurator<StaffPasskeyRecoveryNoticeConsumer> consumerConfigurator,
        IRegistrationContext context
    ) =>
        endpointConfigurator.UseMessageRetry(retry =>
            retry.Intervals(
                TimeSpan.FromSeconds(2),
                TimeSpan.FromSeconds(10),
                TimeSpan.FromSeconds(30)
            )
        );
}
