using Caps.Billing.Application.Abstractions;
using Caps.Billing.Domain;
using Caps.Common.Application;

namespace Caps.Billing.Application.Features.Escrows;

/// <summary>The workflow service holds a review case's fee when the client pays.</summary>
public sealed record HoldCaseEscrowCommand(Guid UserId, Guid ReviewCaseId, long Amount);

/// <summary>
/// Case fees are paid by bank through PayOS: the webhook holds the escrow when the money arrives, so this
/// only checks that hold; credits are never spent on a case. A retry finds the same hold and succeeds.
/// </summary>
public sealed class HoldCaseEscrowHandler(IEscrowRepository escrows)
    : ICommandHandler<HoldCaseEscrowCommand>
{
    public async Task HandleAsync(HoldCaseEscrowCommand command, CancellationToken ct)
    {
        var existing = await escrows.LockByReviewCaseAsync(command.ReviewCaseId, ct);
        if (
            existing is not { Status: EscrowStatus.Held }
            || existing.UserId != command.UserId
            || existing.Amount != command.Amount
        )
        {
            throw BillingErrors.CasePaymentPending();
        }
    }
}
