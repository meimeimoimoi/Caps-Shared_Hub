using Caps.Common.Application;
using Caps.Contracts;
using Caps.Workflow.Application.Features.ReviewCases;
using MassTransit;

namespace Caps.Workflow.Infrastructure.Messaging;

/// <summary>
/// Closes the open cases of an expert whose lock took effect, with a full refund (2026-12-29). Named apart from the
/// expert's and billing's consumers of the same event, as queues are named after the class; the old name stays so
/// no orphan queue keeps collecting these events.
/// </summary>
public sealed class ReportCasesOnAccountSuspendedConsumer(
    ICommandHandler<CloseCasesOfLockedExpertCommand> handler,
    ICommandHandler<RefundSuspendedServiceCommand> refunds
) : IConsumer<AccountStatusChangedEvent>
{
    // An announced lock stops new work at once (Trí 2026-12-29): the waiting requests are refunded like those of a
    // suspended service, accepted cases run on until the lock closes what is left.
    // ponytail: a request paid in the moment before the expert service hides the expert stays open for the expert;
    // the lock closes it at 100% if it is still running then
    public Task Consume(ConsumeContext<AccountStatusChangedEvent> context) =>
        context.Message switch
        {
            { Status: "SUSPENDED", ChangedBy: { } admin } => handler.HandleAsync(
                new(context.Message.UserId, admin),
                context.CancellationToken
            ),
            { Status: "LOCK_SCHEDULED" } => refunds.HandleAsync(
                new(context.Message.UserId, null, context.Message.ChangedAt),
                context.CancellationToken
            ),
            _ => Task.CompletedTask,
        };
}
