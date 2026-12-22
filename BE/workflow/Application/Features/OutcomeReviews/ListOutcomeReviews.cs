using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.OutcomeReviews;

/// <summary>The admin queue of open reviews, or with Closed the decided ones.</summary>
public sealed record ListOutcomeReviewsQuery(bool Closed = false);

/// <summary>Open reviews earliest deadline first; decided ones newest first.</summary>
public sealed class ListOutcomeReviewsHandler(IOutcomeReviewRepository reviews)
    : IQueryHandler<ListOutcomeReviewsQuery, AdminOutcomeReviewResponse[]>
{
    public async Task<AdminOutcomeReviewResponse[]> HandleAsync(
        ListOutcomeReviewsQuery query,
        CancellationToken ct
    )
    {
        var rows = await reviews.ListAsync(!query.Closed, ct);
        return [.. rows.Select(x => AdminOutcomeReviewResponse.From(x.Review, x.Case))];
    }
}

/// <summary>One case's review, for an admin.</summary>
public sealed record GetOutcomeReviewQuery(Guid ReviewCaseId);

/// <summary>Returns the review with the splits the admin may choose.</summary>
public sealed class GetOutcomeReviewHandler(
    IReviewCaseRepository cases,
    IOutcomeReviewRepository reviews
) : IQueryHandler<GetOutcomeReviewQuery, AdminOutcomeReviewResponse>
{
    public async Task<AdminOutcomeReviewResponse> HandleAsync(
        GetOutcomeReviewQuery query,
        CancellationToken ct
    )
    {
        var reviewCase =
            await cases.FindAsync(query.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        var review =
            await reviews.FindByCaseAsync(reviewCase.Id, ct)
            ?? throw WorkflowErrors.OutcomeReviewNotFound();
        return AdminOutcomeReviewResponse.From(review, reviewCase);
    }
}
