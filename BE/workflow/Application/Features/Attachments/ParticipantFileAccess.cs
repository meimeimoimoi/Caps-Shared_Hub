using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.Attachments;

internal static class ParticipantFileAccess
{
    public static async Task<bool> CanOpenAsync(
        ReviewCase reviewCase,
        Guid userId,
        IReviewCaseRepository cases,
        TimeProvider clock,
        CancellationToken ct
    )
    {
        reviewCase.EnsureVisibleTo(userId);
        var closedAt =
            userId == reviewCase.ExpertUserId
            && reviewCase.AcceptedAt is not null
            && !ReviewCase.OpenStatuses.Contains(reviewCase.Status)
                ? await cases.FindLastStatusAtAsync(reviewCase.Id, ct)
                : null;
        return reviewCase.CanOpenFiles(userId, clock.GetUtcNow(), closedAt);
    }

    public static async Task EnsureOpenAsync(
        ReviewCase reviewCase,
        Guid userId,
        IReviewCaseRepository cases,
        TimeProvider clock,
        CancellationToken ct
    )
    {
        if (!await CanOpenAsync(reviewCase, userId, cases, clock, ct))
        {
            throw WorkflowErrors.AttachmentNotFound();
        }
    }
}
