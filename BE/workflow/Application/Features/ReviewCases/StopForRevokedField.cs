using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>The client stops a running case whose expert lost the field it needs.</summary>
public sealed record StopForRevokedFieldCommand(Guid UserId, Guid ReviewCaseId);

/// <summary>Closes the case, refunds the client in full and frees the expert's slot; no violation points.</summary>
public sealed class StopForRevokedFieldHandler(
    IReviewCaseRepository cases,
    ICaseEvidenceRepository evidence,
    IEscrows escrows,
    IExpertSlots slots,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<StopForRevokedFieldCommand, ReviewCaseResponse>
{
    public async Task<ReviewCaseResponse> HandleAsync(
        StopForRevokedFieldCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        reviewCase.EnsureVisibleTo(command.UserId);
        if (!await WasRecordedAsync(evidence, reviewCase.Id, ct))
        {
            throw WorkflowErrors.CaseStatusInvalid(reviewCase.Status);
        }
        var stopped = reviewCase.StopForRevokedField(command.UserId, clock.GetUtcNow());
        // Slot, then money, then save: if a call fails the case keeps running with its fee still held
        await slots.ReleaseAsync(reviewCase.ExpertProfileId, reviewCase.Id, ct);
        await escrows.RefundAsync(reviewCase.Id, ct);
        cases.AddHistory(stopped);
        await events.StatusChangedAsync(reviewCase, stopped, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ReviewCaseResponse.From(reviewCase, command.UserId);
    }

    /// <summary>True once the case was told its expert lost the field (ReviewCase.FieldRevoked step).</summary>
    public static async Task<bool> WasRecordedAsync(
        ICaseEvidenceRepository evidence,
        Guid reviewCaseId,
        CancellationToken ct
    ) =>
        (await evidence.ListStepsAsync(reviewCaseId, ct)).Any(x =>
            x.ToStatus == ReviewCase.FieldRevoked
        );
}
