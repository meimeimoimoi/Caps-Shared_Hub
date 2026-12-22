using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>The expert delivers the review result.</summary>
/// <param name="Result">VERIFIED or CANNOT_VERIFY.</param>
/// <param name="FixReplies">One answer per error the client listed; only while the case is AWAITING_FIX.</param>
public sealed record DeliverReviewCommand(
    Guid UserId,
    Guid ReviewCaseId,
    string? Result,
    string? Summary,
    string? CannotVerifyReason,
    string[]? Citations,
    bool Attested,
    string? RevisedContent,
    FixReply[]? FixReplies = null
);

/// <summary>Hands the result to the client, who then has the acceptance window to confirm.</summary>
public sealed class DeliverReviewHandler(
    IReviewCaseRepository cases,
    IReviewAttachmentRepository attachments,
    IEscrows escrows,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    WorkCalendar? calendar = null
) : ICommandHandler<DeliverReviewCommand, ReviewCaseResponse>
{
    public async Task<ReviewCaseResponse> HandleAsync(
        DeliverReviewCommand command,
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

        // A corrected file sent during the fix is a change too
        var newFile =
            reviewCase.Status == ReviewCaseStatus.AwaitingFix
            && (await attachments.ListAsync(reviewCase.Id, ct)).Any(x =>
                x.UploadedBy == command.UserId && x.UploadedAt >= reviewCase.FixRequestedAt
            );
        var delivered = reviewCase.Deliver(
            reviewCase.ExpertProfileId,
            command.UserId,
            command.Result,
            command.Summary,
            command.CannotVerifyReason,
            command.Citations,
            command.Attested,
            clock.GetUtcNow(),
            command.RevisedContent,
            calendar,
            command.FixReplies,
            newFile
        );
        await escrows.EnsureFeeHeldAsync(reviewCase, ct);
        cases.AddHistory(delivered);
        await events.StatusChangedAsync(reviewCase, delivered, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ReviewCaseResponse.From(reviewCase, command.UserId);
    }
}
