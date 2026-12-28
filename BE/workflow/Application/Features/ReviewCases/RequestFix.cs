using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>The client sends the result back to the expert once.</summary>
/// <param name="Errors">Every error to fix, one entry each; locked once sent.</param>
public sealed record RequestFixCommand(Guid UserId, Guid ReviewCaseId, string[]? Errors);

/// <summary>The fee stays held; the expert has 1 working day to answer each error, else an admin takes the case.</summary>
public sealed class RequestFixHandler(
    IReviewCaseRepository cases,
    IEscrows escrows,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    WorkCalendar? calendar = null
) : ICommandHandler<RequestFixCommand, ReviewCaseResponse>
{
    public async Task<ReviewCaseResponse> HandleAsync(
        RequestFixCommand command,
        CancellationToken ct
    )
    {
        // The row lock keeps the expiry job from auto-confirming the case at the same moment
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        var requested = reviewCase.RequestFix(
            command.UserId,
            command.Errors,
            clock.GetUtcNow(),
            calendar
        );
        await escrows.EnsureFeeHeldAsync(reviewCase, ct);
        cases.AddHistory(requested);
        await events.StatusChangedAsync(reviewCase, requested, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ReviewCaseResponse.From(reviewCase, command.UserId);
    }
}
