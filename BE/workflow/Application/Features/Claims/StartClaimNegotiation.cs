using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;

namespace Caps.Workflow.Application.Features.Claims;

/// <summary>The expiry job's step for a claim the expert did not answer in time.</summary>
public sealed record StartClaimNegotiationCommand(Guid ReviewCaseId);

/// <summary>
/// Starts the 30 days the parties have to agree. Silence admits nothing and moves no money; a claim answered or moved
/// on meanwhile is left alone.
/// </summary>
public sealed class StartClaimNegotiationHandler(
    IReviewCaseRepository cases,
    ICompensationClaimRepository claims,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<StartClaimNegotiationCommand>
{
    public async Task HandleAsync(StartClaimNegotiationCommand command, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        if (
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct) is not { } reviewCase
            || await claims.FindLatestAsync(reviewCase.Id, ct) is not { } claim
            || reviewCase.NegotiateWithoutReply(claim, clock.GetUtcNow()) is not { } history
        )
        {
            return;
        }
        cases.AddHistory(history);
        await events.StatusChangedAsync(reviewCase, history, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }
}
