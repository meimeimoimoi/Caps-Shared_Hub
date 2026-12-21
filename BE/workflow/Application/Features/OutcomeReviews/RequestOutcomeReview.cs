using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.OutcomeReviews;

/// <summary>A party contests how the system ended their case.</summary>
public sealed record RequestOutcomeReviewCommand(Guid UserId, Guid ReviewCaseId, string? Reason);

/// <summary>Opens the review and stops the case's unsent money, so the admin's decision can still be carried out.</summary>
public sealed class RequestOutcomeReviewHandler(
    IReviewCaseRepository cases,
    IOutcomeReviewRepository reviews,
    IReviewedEscrows escrows,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    WorkCalendar? calendar = null
) : ICommandHandler<RequestOutcomeReviewCommand, OutcomeReviewResponse>
{
    public async Task<OutcomeReviewResponse> HandleAsync(
        RequestOutcomeReviewCommand command,
        CancellationToken ct
    )
    {
        // The row lock keeps a double click from asking twice
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        var (review, history) = reviewCase.RequestOutcomeReview(
            command.UserId,
            command.Reason,
            await reviews.FindByCaseAsync(reviewCase.Id, ct),
            clock.GetUtcNow(),
            calendar
        );
        // ponytail: money before saving, so a failed save leaves it stopped until the party asks again (safe to
        // repeat); add a release job if that ever strands a payout
        await escrows.StartReviewAsync(reviewCase.Id, ct);
        reviews.Add(review);
        cases.AddHistory(history);
        await events.StatusChangedAsync(reviewCase, history, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return OutcomeReviewResponse.From(review, reviewCase);
    }
}
