using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Attachments;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>One case seen by one of its parties.</summary>
public sealed record GetReviewCaseQuery(Guid UserId, Guid ReviewCaseId);

/// <summary>Returns the case with the expert's questions; to anyone but its client or expert it does not exist.</summary>.
public sealed class GetReviewCaseHandler(
    IReviewCaseRepository cases,
    IInfoRequestRepository infoRequests,
    IReviewAttachmentRepository attachments
) : IQueryHandler<GetReviewCaseQuery, ReviewCaseResponse>
{
    public async Task<ReviewCaseResponse> HandleAsync(
        GetReviewCaseQuery query,
        CancellationToken ct
    )
    {
        var reviewCase =
            await cases.FindAsync(query.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        reviewCase.EnsureVisibleTo(query.UserId);
        var questions = await infoRequests.ListAsync(reviewCase.Id, ct);
        // An upload file's version holds file details, not draft fields: send its name instead of its content
        var source = await attachments.FindSourceAsync(reviewCase.SourceVersionId, ct);
        var uploaded = source?.FileUrl is not null;
        return ReviewCaseResponse.From(
            reviewCase,
            query.UserId,
            questions,
            source?.DraftContent(),
            uploaded ? OpenSourceFileHandler.FileNameOf(source!.Content) : null,
            // Only a settled case has a statement; its date is the last status change
            reviewCase.Outcome()
                is null
                ? null
                : await cases.FindLastStatusAtAsync(reviewCase.Id, ct)
        );
    }
}
