using Caps.Billing.Application.Features.Payouts;
using Caps.Common.Application;
using Caps.Contracts;
using MassTransit;

namespace Caps.Billing.Infrastructure.Messaging;

/// <summary>Holds the unsent payouts of an account a System Admin suspended in auth; other changes are ignored.</summary>
public sealed class AccountStatusChangedConsumer(
    ICommandHandler<HoldPayoutsOfSuspendedAccountCommand, int> handler
) : IConsumer<AccountStatusChangedEvent>
{
    public async Task Consume(ConsumeContext<AccountStatusChangedEvent> context)
    {
        var m = context.Message;
        await handler.HandleAsync(
            new(m.UserId, m.Status, m.Reason, m.ChangedBy),
            context.CancellationToken
        );
    }
}
