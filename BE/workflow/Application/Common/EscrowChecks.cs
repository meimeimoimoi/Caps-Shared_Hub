using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Common;

/// <summary>Stops a case from moving on after its fee left escrow.</summary>
public static class EscrowChecks
{
    /// <summary>
    /// An accept, withdraw or refund can reach billing while its answer is lost (timeout, failed save): the case
    /// still reads open though the money is gone. Going on would make the expert work unpaid or let an admin decide
    /// a refund nobody pays; repeating the first action, or the expiry job, closes the case.
    /// </summary>
    public static async Task EnsureFeeHeldAsync(
        this IEscrows escrows,
        ReviewCase reviewCase,
        CancellationToken ct
    )
    {
        try
        {
            // Billing only checks the hold here: it answers CASE_PAYMENT_PENDING once the fee is not held
            await escrows.HoldAsync(reviewCase.RequesterUserId, reviewCase.Id, reviewCase.Fee, ct);
        }
        catch (AppException e) when (e.Code == "CASE_PAYMENT_PENDING")
        {
            throw WorkflowErrors.FeeAlreadySettled();
        }
        catch (AppException e) when (e.Type == ErrorType.Unavailable)
        {
            // Billing is down: nobody loses a deadline for it. If the fee was already settled, billing replaces the
            // unsent split of a released fee later (AUD-006) and refuses a split of a refunded one
        }
    }
}
