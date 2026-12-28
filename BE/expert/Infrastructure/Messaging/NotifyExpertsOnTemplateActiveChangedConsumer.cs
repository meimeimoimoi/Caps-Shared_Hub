using Caps.Common.Application;
using Caps.Contracts;
using Caps.Expert.Application.Features.Services;
using MassTransit;

namespace Caps.Expert.Infrastructure.Messaging;

/// <summary>A template was paused or reopened in workflow: its experts are told through the outbox.</summary>
public sealed class NotifyExpertsOnTemplateActiveChangedConsumer(
    ICommandHandler<NotifyDocumentTypeStatusCommand> handler
) : IConsumer<TemplateActiveChangedEvent>
{
    public Task Consume(ConsumeContext<TemplateActiveChangedEvent> context)
    {
        var m = context.Message;
        return handler.HandleAsync(
            new(m.Id, m.Code, m.Name, m.Active, m.OccurredAt),
            context.CancellationToken
        );
    }
}
