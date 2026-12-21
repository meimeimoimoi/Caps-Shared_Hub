using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.OutcomeReviews;

/// <summary>Whether a party may contest how their case ended, and what came of it.</summary>
public sealed record GetMyOutcomeReviewQuery(Guid UserId, Guid ReviewCaseId);

/// <summary>To anyone but the case's client and expert the case does not exist.</summary>
public sealed class GetMyOutcomeReviewHandler(
    IReviewCaseRepository cases,
    IOutcomeReviewRepository reviews,
    TimeProvider clock,
    WorkCalendar? calendar = null
) : IQueryHandler<GetMyOutcomeReviewQuery, MyOutcomeReviewResponse>
{
    public async Task<MyOutcomeReviewResponse> HandleAsync(
        GetMyOutcomeReviewQuery query,
        CancellationToken ct
    )
    {
        var reviewCase =
            await cases.FindAsync(query.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        reviewCase.EnsureVisibleTo(query.UserId);
        if (await reviews.FindByCaseAsync(reviewCase.Id, ct) is { } review)
        {
            return new(null, OutcomeReviewResponse.From(review, reviewCase));
        }
        var until = reviewCase.OutcomeReviewUntil(query.UserId, calendar);
        return new(until > clock.GetUtcNow() ? until : null, null);
    }
}
