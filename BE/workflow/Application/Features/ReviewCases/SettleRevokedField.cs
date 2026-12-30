using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>A System Admin took a field back from the expert (expert field event).</summary>
public sealed record SettleRevokedFieldCommand(
    Guid ExpertUserId,
    string RevokedField,
    IReadOnlyCollection<string> RemainingFields
);

/// <summary>
/// For the expert's open cases whose document type needed the revoked field and none of the remaining ones covers: an
/// unpaid booking is cancelled, a waiting request is refunded
/// in full, a running one gets a step that lets its client stop with a full refund. Delivered cases are left alone, and so
/// are cases whose type never needed the revoked field (its fields may have changed since booking).
/// Safe to run again: a closed request is skipped and a running case is told once.
/// </summary>
public sealed class SettleRevokedFieldHandler(
    IExpertReportRepository stuck,
    ITemplateRepository templates,
    IReviewCaseRepository cases,
    ICaseEvidenceRepository evidence,
    WaitingRequestRefunds refunds,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<SettleRevokedFieldCommand>
{
    public async Task HandleAsync(SettleRevokedFieldCommand command, CancellationToken ct)
    {
        var waiting = new List<Guid>();
        string[] statuses =
        [
            ReviewCaseStatus.AwaitingPayment,
            ReviewCaseStatus.PendingExpertResponse,
            .. ReviewCase.StoppableWhenFieldRevoked,
        ];
        foreach (var open in await stuck.ListStuckAsync(command.ExpertUserId, statuses, ct))
        {
            // A case without a known type was booked before types: nothing to compare with
            var template = open.DocumentType is { } code
                ? await templates.FindByCodeAsync(code, ct)
                : null;
            if (
                template is not { } type
                || !type.ExpertFields.Contains(command.RevokedField)
                || type.CanBeReviewedBy(command.RemainingFields)
            )
            {
                continue;
            }
            if (open.Status == ReviewCaseStatus.PendingExpertResponse)
            {
                waiting.Add(open.Id);
                continue;
            }
            if (await StopForRevokedFieldHandler.WasRecordedAsync(evidence, open.Id, ct))
            {
                continue;
            }
            await using var tx = await unitOfWork.BeginTransactionAsync(ct);
            var running = await cases.FindForUpdateAsync(open.Id, ct);
            var now = clock.GetUtcNow();
            // Not paid yet: nothing to refund, the booking just ends
            var step = running?.Status switch
            {
                null => null,
                ReviewCaseStatus.AwaitingPayment => running.CancelUnpaid(
                    ReviewCase.FieldRevoked,
                    now
                ),
                _ => running.RecordFieldRevoked(now),
            };
            if (running is not null && step is not null)
            {
                cases.AddHistory(step);
                await events.StatusChangedAsync(running, step, ct);
                await unitOfWork.SaveChangesAsync(ct);
            }
            await tx.CommitAsync(ct);
        }
        await refunds.RefundAsync(waiting, ReviewCase.FieldRevoked, ct);
    }
}
