using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.Checklists;

/// <summary>Publishes one draft version.</summary>
public sealed record PublishReviewChecklistCommand(Guid UserId, Guid ChecklistId);

/// <summary>Publishes the draft and retires the version clients filled in before.</summary>
public sealed class PublishReviewChecklistHandler(
    IReviewChecklistRepository checklists,
    ITemplateRepository templates,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<PublishReviewChecklistCommand, ReviewChecklistResponse>
{
    public async Task<ReviewChecklistResponse> HandleAsync(
        PublishReviewChecklistCommand command,
        CancellationToken ct
    )
    {
        // The row lock makes a save that runs at the same time wait, then start the next version
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var draft =
            await checklists.FindForUpdateAsync(command.ChecklistId, ct)
            ?? throw WorkflowErrors.ChecklistNotFound();
        var current = await checklists.FindPublishedAsync(draft.DocumentType, draft.TaxYear, ct);
        draft.Publish(current, command.UserId, clock.GetUtcNow());
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        var template = await templates.FindByCodeAsync(draft.DocumentType, ct);
        return ReviewChecklistResponse.From(draft, template?.Name);
    }
}
