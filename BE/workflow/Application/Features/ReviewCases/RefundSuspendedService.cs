using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>
/// A system admin suspended one of the expert's services (expert service event), or every one of them by
/// announcing a lock of the account (ServiceCode null).
/// </summary>
public sealed record RefundSuspendedServiceCommand(
    Guid ExpertUserId,
    string? ServiceCode,
    DateTimeOffset SuspendedAt
);

/// <summary>Refunds that service's paid requests the expert has not accepted; accepted cases finish as usual.</summary>
public sealed class RefundSuspendedServiceHandler(
    IReviewCaseRepository cases,
    WaitingRequestRefunds refunds
) : ICommandHandler<RefundSuspendedServiceCommand>
{
    public async Task HandleAsync(RefundSuspendedServiceCommand command, CancellationToken ct)
    {
        var waiting = new List<Guid>();
        // ponytail: one read per waiting request, bounded by the expert's open slots; batch it if that grows
        foreach (
            var id in await cases.ListPendingIdsAsync(command.ExpertUserId, command.ServiceCode, ct)
        )
        {
            // Paid after the suspension means booked once the service was back: a late event leaves it alone
            if ((await cases.FindAsync(id, ct))?.PaidAt <= command.SuspendedAt)
            {
                waiting.Add(id);
            }
        }
        await refunds.RefundAsync(waiting, ReviewCase.ServiceSuspended, ct);
    }
}
