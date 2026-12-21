using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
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
        CancellationToken ct,
        ILocalPrivacyJournal? policy = null,
        ILocalRetention? retention = null
    )
    {
        reviewCase.EnsureVisibleTo(userId);
        var closedAt =
            userId == reviewCase.ExpertUserId
            && reviewCase.AcceptedAt is not null
            && !ReviewCase.OpenStatuses.Contains(reviewCase.Status)
                ? await cases.FindLastStatusAtAsync(reviewCase.Id, ct)
                : null;
        if (userId == reviewCase.RequesterUserId && retention != null)
        {
            return await retention.WithinDownloadWindowAsync(reviewCase.Id, ct);
        }
        var days =
            policy?.ReadSetting("expertView", reviewCase.CreatedAt)
            ?? ReviewCase.ExpertFileAccessDays;
        return reviewCase.CanOpenFiles(userId, clock.GetUtcNow(), closedAt, days);
    }

    public static async Task EnsureOpenAsync(
        ReviewCase reviewCase,
        Guid userId,
        IReviewCaseRepository cases,
        TimeProvider clock,
        CancellationToken ct,
        ILocalPrivacyJournal? policy = null,
        ILocalRetention? retention = null
    )
    {
        if (!await CanOpenAsync(reviewCase, userId, cases, clock, ct, policy, retention))
        {
            throw WorkflowErrors.AttachmentNotFound();
        }
    }
}
