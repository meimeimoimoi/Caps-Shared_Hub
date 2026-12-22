using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.Disputes;

/// <summary>An admin ends a case whose expert was locked, with what they checked.</summary>
public sealed record RefundCaseOfLockedExpertCommand(
    Guid AdminUserId,
    Guid ReviewCaseId,
    Guid ReportId,
    string? Outcome
);

/// <summary>Closes the case and its report, orders the client's full refund and frees the expert's slot.</summary>
public sealed class RefundCaseOfLockedExpertHandler(
    IReviewCaseRepository cases,
    IExpertReportRepository reports,
    IEscrows escrows,
    IExpertSlots slots,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<RefundCaseOfLockedExpertCommand, ExpertReportResponse>
{
    public async Task<ExpertReportResponse> HandleAsync(
        RefundCaseOfLockedExpertCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        var report =
            await reports.FindAsync(reviewCase.Id, command.ReportId, ct)
            ?? throw WorkflowErrors.ExpertReportNotFound();
        var now = clock.GetUtcNow();
        var closed = reviewCase.CloseForLockedExpert(report, command.AdminUserId, now);
        report.Close(command.AdminUserId, command.Outcome, now);
        // Slot, then money, then save: if a call fails the case keeps running with its fee still held. A request
        // never accepted has no slot, and releasing none is allowed
        await slots.ReleaseAsync(reviewCase.ExpertProfileId, reviewCase.Id, ct);
        await escrows.RefundAsync(reviewCase.Id, ct);
        cases.AddHistory(closed);
        await events.StatusChangedAsync(reviewCase, closed, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ExpertReportResponse.From(report);
    }
}
