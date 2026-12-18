using MassTransit;

namespace Caps.Notification.Features.AuditLogs;

/// <summary>Retries temporary archive failures before the broker retains the event in its error queue.</summary>
public sealed class AuditRecordedConsumerDefinition : ConsumerDefinition<AuditRecordedConsumer>
{
    protected override void ConfigureConsumer(
        IReceiveEndpointConfigurator endpointConfigurator,
        IConsumerConfigurator<AuditRecordedConsumer> consumerConfigurator,
        IRegistrationContext context
    ) =>
        endpointConfigurator.UseMessageRetry(retry =>
        {
            retry.Handle<HttpRequestException>(error =>
                error.StatusCode is null || (int)error.StatusCode >= 500
            );
            retry.Handle<TaskCanceledException>();
            retry.Intervals(
                TimeSpan.FromSeconds(2),
                TimeSpan.FromSeconds(10),
                TimeSpan.FromSeconds(30)
            );
        });
}
