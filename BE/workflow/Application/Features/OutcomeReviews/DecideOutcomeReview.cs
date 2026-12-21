using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.OutcomeReviews;

/// <summary>An admin decides a review.</summary>
/// <param name="Split">Another row of the split table (ReviewCase.SplitRows); null keeps the outcome.</param>
public sealed record DecideOutcomeReviewCommand(
    Guid AdminUserId,
    Guid ReviewCaseId,
    string? Split,
    string? Note
);

/// <summary>Records the final decision and gives billing the final split; staff still send each payout themselves.</summary>
public sealed class DecideOutcomeReviewHandler(
    IReviewCaseRepository cases,
    IOutcomeReviewRepository reviews,
    IReviewedEscrows escrows,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<DecideOutcomeReviewCommand, AdminOutcomeReviewResponse>
{
    public async Task<AdminOutcomeReviewResponse> HandleAsync(
        DecideOutcomeReviewCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        var review =
            await reviews.FindByCaseAsync(reviewCase.Id, ct)
            ?? throw WorkflowErrors.OutcomeReviewNotFound();
        var decided = reviewCase.DecideOutcomeReview(
            review,
            command.AdminUserId,
            command.Split,
            command.Note,
            clock.GetUtcNow()
        );
        // Money, then save: if billing fails the review stays open and the admin decides again
        await escrows.EndReviewAsync(reviewCase, ct);
        cases.AddHistory(decided);
        await events.StatusChangedAsync(reviewCase, decided, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return AdminOutcomeReviewResponse.From(review, reviewCase);
    }
}
