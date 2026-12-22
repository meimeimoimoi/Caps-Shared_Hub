using Caps.Billing.Application.Features.Payouts;
using Caps.Common.Application;
using Caps.Contracts;
using MassTransit;

namespace Caps.Billing.Infrastructure.Messaging;

/// <summary>
/// Holds the payouts of an account a System Admin suspended in auth. Named apart from the expert service's consumer
/// of the same event: queues are named after the class, and a shared queue gives each event to only one of them.
/// </summary>
public sealed class HoldPayoutsOnAccountSuspendedConsumer(
    ICommandHandler<HoldPayoutsOfSuspendedAccountCommand, int> handler
) : IConsumer<AccountStatusChangedEvent>
{
    public async Task Consume(ConsumeContext<AccountStatusChangedEvent> context)
    {
        var m = context.Message;
        await handler.HandleAsync(
            new(m.UserId, m.Status, m.Reason, m.ChangedBy, m.ChangedAt),
            context.CancellationToken
        );
    }
}
