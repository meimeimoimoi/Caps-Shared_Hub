using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>The expert turns down a paid request with a reason.</summary>
public sealed record DeclineReviewCommand(Guid UserId, Guid ReviewCaseId, string? Reason);

/// <summary>Closes the case and refunds the client in full.</summary>
public sealed class DeclineReviewHandler(
    IReviewCaseRepository cases,
    IEscrows escrows,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<DeclineReviewCommand, ReviewCaseResponse>
{
    public async Task<ReviewCaseResponse> HandleAsync(
        DeclineReviewCommand command,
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

        var now = clock.GetUtcNow();
        reviewCase.KeepDeclineReason(reviewCase.ExpertProfileId, command.Reason, now);
        await unitOfWork.SaveChangesAsync(ct);
        try
        {
            await escrows.RefundAsync(reviewCase.Id, ct);
        }
        catch (AppException) when (!ct.IsCancellationRequested)
        {
            // Billing failed: the case stays pending with the reason kept, so the expert may retry, and the expiry
            // job closes it as declined (refund, no NO_RESPONSE point) at the response deadline
            await tx.CommitAsync(ct);
            throw;
        }
        var declined = reviewCase.Decline(
            reviewCase.ExpertProfileId,
            command.UserId,
            command.Reason,
            now
        );
        cases.AddHistory(declined);
        await events.StatusChangedAsync(reviewCase, declined, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ReviewCaseResponse.From(reviewCase, command.UserId);
    }
}
