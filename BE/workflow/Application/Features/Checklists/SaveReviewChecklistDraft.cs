using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.Checklists;

/// <summary>An admin's rows for the next version of a document type and tax year.</summary>
public sealed record SaveReviewChecklistDraftCommand(
    Guid UserId,
    string? DocumentType,
    int TaxYear,
    IReadOnlyList<ChecklistItem>? Items
);

/// <summary>Saves the rows into the open draft, or starts the next version.</summary>
public sealed class SaveReviewChecklistDraftHandler(
    IReviewChecklistRepository checklists,
    ITemplateRepository templates,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<SaveReviewChecklistDraftCommand, ReviewChecklistResponse>
{
    public async Task<ReviewChecklistResponse> HandleAsync(
        SaveReviewChecklistDraftCommand command,
        CancellationToken ct
    )
    {
        var template =
            await templates.FindByCodeAsync(command.DocumentType ?? "", ct)
            ?? throw WorkflowErrors.ChecklistInvalid("unknown document template");
        // The row lock keeps a version published meanwhile unchanged: this save then starts the next one.
        // ponytail: two admins editing one draft overwrite each other, add a row version if that happens
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var latest = await checklists.FindLatestForUpdateAsync(
            command.DocumentType,
            command.TaxYear,
            ct
        );
        var draft = ReviewChecklist.SaveDraft(
            latest,
            command.DocumentType,
            command.TaxYear,
            command.Items,
            command.UserId,
            clock.GetUtcNow()
        );
        if (draft != latest)
            checklists.Add(draft);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ReviewChecklistResponse.From(draft, template.Name);
    }
}
