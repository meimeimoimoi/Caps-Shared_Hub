using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>An admin's lock on an account took effect; the account may be the expert of open cases.</summary>
public sealed record CloseCasesOfLockedExpertCommand(Guid ExpertUserId, Guid AdminUserId);

/// <summary>
/// Ends every open case of the locked expert (2026-12-29): an unpaid booking is cancelled, the rest close as declined
/// with a full refund and no violation points. Each case commits on its own, so a retry after billing failed skips
/// the ones already closed.
/// </summary>
public sealed class CloseCasesOfLockedExpertHandler(
    IExpertReportRepository open,
    IReviewCaseRepository cases,
    IReviewDisputeRepository disputes,
    IEscrows escrows,
    IExpertSlots slots,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<CloseCasesOfLockedExpertCommand>
{
    private static readonly string[] Statuses =
    [
        ReviewCaseStatus.AwaitingPayment,
        .. ReviewCase.ClosedWhenExpertLocked,
    ];

    public async Task HandleAsync(CloseCasesOfLockedExpertCommand command, CancellationToken ct)
    {
        foreach (var found in await open.ListStuckAsync(command.ExpertUserId, Statuses, ct))
        {
            await using var tx = await unitOfWork.BeginTransactionAsync(ct);
            var reviewCase = await cases.FindForUpdateAsync(found.Id, ct);
            if (reviewCase is null || !Statuses.Contains(reviewCase.Status))
            {
                continue;
            }
            var now = clock.GetUtcNow();
            ReviewStatusHistory closed;
            if (reviewCase.Status == ReviewCaseStatus.AwaitingPayment)
            {
                closed = reviewCase.CancelUnpaid(ReviewCase.ExpertLocked, now);
            }
            else
            {
                var dispute =
                    reviewCase.Status == ReviewCaseStatus.Disputed
                        ? await disputes.FindByCaseAsync(reviewCase.Id, ct)
                        : null;
                closed = reviewCase.CloseForLockedExpert(command.AdminUserId, dispute, now);
                // Slot, then money, then save: if billing fails the case stays open and the retry picks it up.
                // ponytail: billing down past MassTransit's retries leaves the event in the error queue; move it back
                // to retry, or add a sweep job if that ever happens in practice
                await slots.ReleaseAsync(reviewCase.ExpertProfileId, reviewCase.Id, ct);
                await escrows.RefundAsync(reviewCase.Id, ct);
            }
            cases.AddHistory(closed);
            await events.StatusChangedAsync(reviewCase, closed, ct);
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
    }
}
