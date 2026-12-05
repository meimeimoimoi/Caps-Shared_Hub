using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>Moves a case whose PayOS fee billing holds on to the expert (from the client or CaseFeePaidEvent).</summary>
public sealed record PayReviewCommand(Guid UserId, Guid ReviewCaseId);

/// <summary>
/// Holds the frozen fee in billing escrow and sends the case to the expert.
/// The domain step runs first, so an expired or already paid case never touches the client's credits.
/// </summary>
public sealed class PayReviewHandler(
    IReviewCaseRepository cases,
    IExpertOfferings offerings,
    IEscrows escrows,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    WorkCalendar? calendar = null
) : ICommandHandler<PayReviewCommand, ReviewCaseResponse>
{
    public async Task<ReviewCaseResponse> HandleAsync(
        PayReviewCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        reviewCase.EnsureRequester(command.UserId);
        // Billing's CaseFeePaidEvent and the client's page both call this: the second one just reads the case
        if (reviewCase.PaidAt != null)
            return ReviewCaseResponse.From(reviewCase, command.UserId);
        var now = clock.GetUtcNow();
        // PayOS money that landed after the deadline is still held: queue its bank refund, then refuse as before
        if (
            reviewCase.Status == ReviewCaseStatus.CancelledUnpaid
            || (
                reviewCase.Status == ReviewCaseStatus.AwaitingPayment
                && now >= reviewCase.PaymentDeadline
            )
        )
        {
            await RefundLatePaymentAsync(reviewCase.Id, ct);
        }
        var paid = reviewCase.ConfirmPayment(now, calendar);
        //Suspended, unpriced or full since booking: paying would only end in a refund at the response deadline
        if (
            reviewCase.ServiceCode is { } serviceCode
            && await offerings.FindAsync(reviewCase.ExpertProfileId, serviceCode, ct) is null
        )
        {
            throw WorkflowErrors.ExpertServiceUnavailable();
        }

        // Billing allows one escrow per case, so a double click fails there instead of paying twice
        await escrows.HoldAsync(command.UserId, reviewCase.Id, reviewCase.Fee, ct);
        cases.AddHistory(paid);
        // Saved with the step: the outbox sends it only once this transaction commits
        await events.RequestedAsync(reviewCase, ct);
        // a failed save after the hold leaves credits held; the expiry job refunds it
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ReviewCaseResponse.From(reviewCase, command.UserId);
    }

    private async Task RefundLatePaymentAsync(Guid reviewCaseId, CancellationToken ct)
    {
        try
        {
            await escrows.RefundAsync(reviewCaseId, ct);
        }
        catch (AppException e) when (e.Code == "ESCROW_NOT_FOUND")
        {
            // Nothing was paid
        }
    }
}
