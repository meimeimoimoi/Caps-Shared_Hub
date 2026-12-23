using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>The expiry job's step for one review case whose deadline passed.</summary>
public sealed record ExpireReviewCaseCommand(Guid ReviewCaseId);

/// <summary>
/// Moves an overdue case to its timeout status and settles the money: an expert who never answered refunds the
/// client; no delivery, an unconfirmed delivery or a silent client splits the fee by the frozen rules. An
/// unanswered fix request becomes a dispute for a system admin and moves no money.
/// A case that is no longer overdue (already handled, or moved by a user meanwhile) is left alone.
/// </summary>
public sealed class ExpireReviewCaseHandler(
    IReviewCaseRepository cases,
    IInfoRequestRepository infoRequests,
    IReviewDisputeRepository disputes,
    IEscrows escrows,
    IExpertSlots slots,
    EasyPayReports easyPay,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    WorkCalendar? calendar = null
) : ICommandHandler<ExpireReviewCaseCommand>
{
    public async Task HandleAsync(ExpireReviewCaseCommand command, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase = await cases.FindForUpdateAsync(command.ReviewCaseId, ct);
        if (reviewCase is null)
        {
            return;
        }
        var now = clock.GetUtcNow();
        var history = reviewCase.ExpireIfOverdue(now, calendar);
        if (history is null && reviewCase.Status == ReviewCaseStatus.AwaitingUserInformation)
        {
            var request = await infoRequests.FindOpenForUpdateAsync(reviewCase.Id, ct);
            history = request is null ? null : reviewCase.TerminateForNoResponse(request, now);
        }
        if (reviewCase.EscalateUnansweredFix(now, calendar) is { } escalated)
        {
            disputes.Add(escalated.Dispute);
            history = escalated.History;
        }
        if (history is null)
        {
            return;
        }

        // Money before saving: if billing fails nothing is saved and the next run retries; every call is idempotent
        switch (reviewCase.Status)
        {
            case ReviewCaseStatus.CancelledUnpaid:
                // A payment whose save failed after billing held the credits still reads unpaid: refund that hold
                try
                {
                    await escrows.RefundAsync(reviewCase.Id, ct);
                }
                catch (AppException e) when (e.Code == "ESCROW_NOT_FOUND")
                {
                    // The usual case: the client never paid
                }
                break;
            case ReviewCaseStatus.ExpertTimeout or ReviewCaseStatus.ExpertDeclined:
                await escrows.RefundAsync(reviewCase.Id, ct);
                break;
            case ReviewCaseStatus.DeliveryOverdue
            or ReviewCaseStatus.AutoConfirmed
            or ReviewCaseStatus.Terminated:
                // The slot first, so a failure there leaves the fee held
                await slots.ReleaseAsync(reviewCase.ExpertProfileId, reviewCase.Id, ct);
                await escrows.ReleaseAsync(
                    reviewCase.Id,
                    reviewCase.ExpertUserId,
                    reviewCase.ExpertEmail,
                    // The refund for a missing delivery waits while the expert may contest it
                    reviewCase.Settle() with
                    {
                        RefundFrom = reviewCase.RefundFrom(calendar),
                    },
                    ct
                );
                break;
        }
        await easyPay.ReportIfRepeatedAsync(reviewCase, ct);
        cases.AddHistory(history);
        await events.StatusChangedAsync(reviewCase, history, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }
}
