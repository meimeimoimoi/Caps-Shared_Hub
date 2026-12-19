using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.Claims;

/// <summary>An admin records how the negotiation ended.</summary>
public sealed record CloseClaimCommand(
    Guid AdminUserId,
    Guid ReviewCaseId,
    bool Agreed,
    string? Note
);

/// <summary>Records the outcome only; the platform moves no money for a claim.</summary>
public sealed class CloseClaimHandler(
    IReviewCaseRepository cases,
    ICompensationClaimRepository claims,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<CloseClaimCommand, ClaimResponse>
{
    public async Task<ClaimResponse> HandleAsync(CloseClaimCommand command, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        var claim =
            await claims.FindLatestAsync(reviewCase.Id, ct) ?? throw WorkflowErrors.ClaimNotFound();
        var history = reviewCase.CloseClaim(
            claim,
            command.AdminUserId,
            command.Agreed,
            command.Note,
            clock.GetUtcNow()
        );
        cases.AddHistory(history);
        await events.StatusChangedAsync(reviewCase, history, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ClaimResponse.From(claim);
    }
}
