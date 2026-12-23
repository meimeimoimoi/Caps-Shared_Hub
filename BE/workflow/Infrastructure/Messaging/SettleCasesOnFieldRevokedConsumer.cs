using Caps.Common.Application;
using Caps.Contracts;
using Caps.Workflow.Application.Features.ReviewCases;
using MassTransit;

namespace Caps.Workflow.Infrastructure.Messaging;

/// <summary>
/// Settles the cases of an expert whose field an admin took back. Named apart from the notification service's consumer
/// of the same event, as queues are named after the class.
/// </summary>
public sealed class SettleCasesOnFieldRevokedConsumer(
    ICommandHandler<SettleRevokedFieldCommand> handler
) : IConsumer<ExpertFieldChangeDecidedEvent>
{
    public Task Consume(ConsumeContext<ExpertFieldChangeDecidedEvent> context) =>
        context.Message is { Outcome: "REVOKED", RemainingFields: { } remaining }
            ? handler.HandleAsync(
                new(context.Message.UserId, context.Message.Field, [.. remaining]),
                context.CancellationToken
            )
            : Task.CompletedTask;
}
