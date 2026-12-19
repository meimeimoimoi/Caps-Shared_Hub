using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.Claims;

/// <summary>The expert answers a claim.</summary>
public sealed record ReplyToClaimCommand(Guid UserId, Guid ReviewCaseId, string? Reply);

/// <summary>Stores the expert's one answer, for the client, the second expert and the admin to read.</summary>
public sealed class ReplyToClaimHandler(
    IReviewCaseRepository cases,
    ICompensationClaimRepository claims,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<ReplyToClaimCommand, ClaimResponse>
{
    public async Task<ClaimResponse> HandleAsync(ReplyToClaimCommand command, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        reviewCase.EnsureVisibleTo(command.UserId);
        var claim =
            await claims.FindLatestAsync(reviewCase.Id, ct) ?? throw WorkflowErrors.ClaimNotFound();
        var history = reviewCase.ReplyToClaim(
            claim,
            command.UserId,
            command.Reply,
            clock.GetUtcNow()
        );
        cases.AddHistory(history);
        await events.StatusChangedAsync(reviewCase, history, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ClaimResponse.From(claim);
    }
}
