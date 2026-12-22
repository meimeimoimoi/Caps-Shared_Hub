using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.Disputes;

/// <summary>A system admin decides a dispute.</summary>
/// <param name="RefundPct">Share of the fee returned to the client, 0 to 100.</param>
public sealed record ResolveDisputeCommand(
    Guid AdminUserId,
    Guid ReviewCaseId,
    short RefundPct,
    string? Note
);

/// <summary>
/// Closes the case with the admin's refund; the rest of the fee splits by the frozen platform fee, and the
/// expert's slot is freed.
/// </summary>
public sealed class ResolveDisputeHandler(
    IReviewCaseRepository cases,
    IReviewDisputeRepository disputes,
    IEscrows escrows,
    IExpertSlots slots,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<ResolveDisputeCommand, DisputeResponse>
{
    public async Task<DisputeResponse> HandleAsync(
        ResolveDisputeCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewcase =
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        var dispute =
            await disputes.FindByCaseAsync(reviewcase.Id, ct)
            ?? throw WorkflowErrors.DisputeNotFound();
        if (dispute.AssignedStaffId != command.AdminUserId)
        {
            throw WorkflowErrors.DisputeFileAccessDenied();
        }
        var resolved = reviewcase.ResolveDispute(
            dispute,
            command.AdminUserId,
            command.RefundPct,
            command.Note,
            clock.GetUtcNow()
        );

        // Slot, then money, then save: if a call fails the dispute stays open and the admin can retry
        await slots.ReleaseAsync(reviewcase.ExpertProfileId, reviewcase.Id, ct);
        await escrows.ReleaseAsync(
            reviewcase.Id,
            reviewcase.ExpertUserId,
            reviewcase.ExpertEmail,
            reviewcase.Settle(),
            ct
        );

        cases.AddHistory(resolved);
        await events.StatusChangedAsync(reviewcase, resolved, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return DisputeResponse.From(dispute);
    }
}
