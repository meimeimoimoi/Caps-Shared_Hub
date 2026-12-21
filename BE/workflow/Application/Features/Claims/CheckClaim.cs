using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.Claims;

/// <summary>An admin accepts or refuses a claim's papers.</summary>
public sealed record CheckClaimCommand(
    Guid AdminUserId,
    Guid ReviewCaseId,
    bool Accepted,
    string? Note
);

/// <summary>
/// Accepting tells the expert and opens the case's files to them again; a refusal needs a reason, and so does
/// accepting while the same client claims on another case.
/// </summary>
public sealed class CheckClaimHandler(
    IReviewCaseRepository cases,
    ICompensationClaimRepository claims,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    WorkCalendar? calendar = null
) : ICommandHandler<CheckClaimCommand, ClaimResponse>
{
    public async Task<ClaimResponse> HandleAsync(CheckClaimCommand command, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        var claim =
            await claims.FindLatestAsync(reviewCase.Id, ct) ?? throw WorkflowErrors.ClaimNotFound();
        var others = await claims.ListOthersAsync(reviewCase, ct);
        var history = reviewCase.CheckClaim(
            claim,
            command.AdminUserId,
            command.Accepted,
            command.Note,
            clock.GetUtcNow(),
            calendar,
            others.Count > 0
        );
        cases.AddHistory(history);
        await events.StatusChangedAsync(reviewCase, history, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ClaimResponse.From(claim);
    }
}
