using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.Claims;

/// <summary>An admin records what a second expert says about the fault.</summary>
public sealed record RecordClaimOpinionCommand(
    Guid AdminUserId,
    Guid ReviewCaseId,
    string? Opinion
);

/// <summary>Starts the 30 days the parties have to agree.</summary>
public sealed class RecordClaimOpinionHandler(
    IReviewCaseRepository cases,
    ICompensationClaimRepository claims,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<RecordClaimOpinionCommand, ClaimResponse>
{
    public async Task<ClaimResponse> HandleAsync(
        RecordClaimOpinionCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        var claim =
            await claims.FindLatestAsync(reviewCase.Id, ct) ?? throw WorkflowErrors.ClaimNotFound();
        var history = reviewCase.RecordClaimOpinion(
            claim,
            command.AdminUserId,
            command.Opinion,
            clock.GetUtcNow()
        );
        cases.AddHistory(history);
        await events.StatusChangedAsync(reviewCase, history, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ClaimResponse.From(claim);
    }
}
