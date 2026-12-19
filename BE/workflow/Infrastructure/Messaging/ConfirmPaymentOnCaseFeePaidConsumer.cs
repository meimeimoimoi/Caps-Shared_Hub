using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Contracts;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.ReviewCases;
using MassTransit;

namespace Caps.Workflow.Infrastructure.Messaging;

/// <summary>
/// Runs the client's pay step once billing holds a PayOS case fee, so a closed page never leaves a paid case
/// waiting until it is cancelled. A late payment is refunded inside the step.
/// </summary>
public sealed class ConfirmPaymentOnCaseFeePaidConsumer(
    ICommandHandler<PayReviewCommand, ReviewCaseResponse> handler
) : IConsumer<CaseFeePaidEvent>
{
    public async Task Consume(ConsumeContext<CaseFeePaidEvent> context)
    {
        try
        {
            await handler.HandleAsync(
                new(context.Message.ClientUserId, context.Message.ReviewCaseId),
                context.CancellationToken
            );
        }
        catch (AppException e) when (e.Type != ErrorType.Unavailable)
        {
            // A refusal (deadline passed, service no longer bookable) is final; the expiry job settles the money.
            // A service that is down is no refusal: the message is retried
        }
    }
}
