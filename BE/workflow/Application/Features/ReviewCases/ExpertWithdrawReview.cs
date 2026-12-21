using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>The expert reports that they cannot complete a case they accepted, with a reason.</summary>
public sealed record ExpertWithdrawReviewCommand(Guid UserId, Guid ReviewCaseId, string? Reason);

/// <summary>Closes the case, refunds the client in full and frees the expert's slot.</summary>
public sealed class ExpertWithdrawReviewHandler(
    IReviewCaseRepository cases,
    IEscrows escrows,
    IExpertSlots slots,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    WorkCalendar? calendar = null
) : ICommandHandler<ExpertWithdrawReviewCommand, ReviewCaseResponse>
{
    public async Task<ReviewCaseResponse> HandleAsync(
        ExpertWithdrawReviewCommand command,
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

        // Waiting for the client stops the clock: what counts is when the question was asked
        var pausedAt =
            reviewCase.Status == ReviewCaseStatus.AwaitingUserInformation
                ? await cases.FindLastStatusAtAsync(reviewCase.Id, ct)
                : null;
        var withdrawn = reviewCase.WithdrawAccepted(
            reviewCase.ExpertProfileId,
            command.UserId,
            command.Reason,
            clock.GetUtcNow(),
            calendar,
            pausedAt
        );
        // Slot, then money, then save: if a call fails the case keeps running with its fee still held
        await slots.ReleaseAsync(reviewCase.ExpertProfileId, reviewCase.Id, ct);
        await escrows.RefundAsync(reviewCase.Id, ct);
        cases.AddHistory(withdrawn);
        await events.StatusChangedAsync(reviewCase, withdrawn, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ReviewCaseResponse.From(reviewCase, command.UserId);
    }
}
