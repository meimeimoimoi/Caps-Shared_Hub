using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>The expert asks the client for missing information during the review.</summary>
public sealed record RequestInformationCommand(
    Guid UserId,
    Guid ReviewCaseId,
    string? Message,
    string? Reason
);

/// <summary>Pauses the review until the client answers or the information window ends.</summary>
public sealed class RequestInformationHandler(
    IReviewCaseRepository cases,
    IInfoRequestRepository infoRequests,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    WorkCalendar? calendar = null
) : ICommandHandler<RequestInformationCommand, ReviewCaseResponse>
{
    public async Task<ReviewCaseResponse> HandleAsync(
        RequestInformationCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        if (reviewCase.ExpertUserId != command.UserId)
        {
            throw WorkflowErrors.ReviewCaseNotFound();
        }

        var (request, paused) = reviewCase.RequestInformation(
            reviewCase.ExpertProfileId,
            command.UserId,
            InfoRequest.Question(command.Message, command.Reason),
            clock.GetUtcNow(),
            calendar
        );
        infoRequests.Add(request);
        cases.AddHistory(paused);
        // Saved with the step: the outbox sends it only once this transaction commits
        await events.InfoRequestedAsync(reviewCase, request, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ReviewCaseResponse.From(reviewCase, command.UserId);
    }
}
