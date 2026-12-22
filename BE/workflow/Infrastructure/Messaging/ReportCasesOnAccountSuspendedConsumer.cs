using Caps.Common.Application;
using Caps.Contracts;
using Caps.Workflow.Application.Features.Disputes;
using MassTransit;

namespace Caps.Workflow.Infrastructure.Messaging;

/// <summary>
/// Tells staff which running cases a locked expert leaves behind. Named apart from the expert's and billing's
/// consumers of the same event, as queues are named after the class.
/// </summary>
public sealed class ReportCasesOnAccountSuspendedConsumer(
    ICommandHandler<ReportCasesOfLockedExpertCommand> handler
) : IConsumer<AccountStatusChangedEvent>
{
    public Task Consume(ConsumeContext<AccountStatusChangedEvent> context) =>
        context.Message is { Status: "SUSPENDED", ChangedBy: { } admin }
            ? handler.HandleAsync(new(context.Message.UserId, admin), context.CancellationToken)
            : Task.CompletedTask;
}
