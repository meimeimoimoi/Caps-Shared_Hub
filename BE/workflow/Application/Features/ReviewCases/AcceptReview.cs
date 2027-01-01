using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>The expert signs the service contract the client offered and takes the paid request.</summary>
public sealed record AcceptReviewCommand(Guid UserId, Guid ReviewCaseId, string? ContractVersion);

/// <summary>Starts the review; the delivery deadline counts from now with the frozen turnaround.</summary>
public sealed class AcceptReviewHandler(
    IReviewCaseRepository cases,
    IEscrows escrows,
    IExpertSlots slots,
    WaitingRequestRefunds refunds,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    WorkCalendar? calendar = null,
    IRealtimeNotifier? realtime = null
) : ICommandHandler<AcceptReviewCommand, ReviewCaseResponse>
{
    public async Task<ReviewCaseResponse> HandleAsync(
        AcceptReviewCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();

        //The token carries the user id only; the case froze the expert's user id at booking
        if (reviewCase.ExpertUserId != command.UserId)
        {
            throw WorkflowErrors.ReviewCaseNotFound();
        }

        reviewCase.SignAsExpert(command.UserId, command.ContractVersion);
        var accepted = reviewCase.Accept(
            reviewCase.ExpertProfileId,
            command.UserId,
            clock.GetUtcNow(),
            calendar
        );
        await escrows.EnsureFeeHeldAsync(reviewCase, ct);
        cases.AddHistory(accepted);
        int freeSlots;
        try
        {
            // Atomic in the expert service: a full expert fails here and the case stays pending
            freeSlots = await slots.TakeAsync(reviewCase.ExpertProfileId, reviewCase.Id, ct);
            await events.StatusChangedAsync(reviewCase, accepted, ct);
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch
        {
            await GiveBackAsync(reviewCase);
            throw;
        }
        if (
            realtime != null
            && reviewCase.AgreedContractVersion != null
            && reviewCase.ExpertContractVersion != null
        )
        {
            await realtime.ChangedAsync("legal.review-cases", [], [Permission.UserManage], ct);
        }
        if (freeSlots == 0)
        {
            // The expert is full: the other paid requests could only wait out the response deadline
            var waiting = await cases.ListPendingIdsAsync(reviewCase.ExpertUserId, null, ct);
            await refunds.RefundAsync(waiting, ReviewCase.ExpertFull, ct);
        }
        return ReviewCaseResponse.From(reviewCase, command.UserId);
    }

    // Nothing else frees the slot of a request that was never accepted, so it would shrink the capacity for good
    private async Task GiveBackAsync(ReviewCase reviewCase)
    {
        try
        {
            await slots.ReleaseAsync(
                reviewCase.ExpertProfileId,
                reviewCase.Id,
                CancellationToken.None
            );
        }
        catch (AppException)
        {
            // The expert service is down: accepting again reuses the slot (it is keyed by case)
        }
    }
}
