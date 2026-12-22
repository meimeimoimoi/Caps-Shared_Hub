using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Features.Checklists;

// Runs only inside the decision transaction, never as a standalone command.
internal static class PublishReviewChecklist
{
    internal static async Task ApplyAsync(
        TemplateVersion version,
        IReviewChecklistRepository checklists,
        Guid checker,
        DateTimeOffset now,
        CancellationToken ct
    )
    {
        var proposal = version.Proposal!;
        var code = version.Template.Code;
        var year = version.TaxYear;
        var current = await checklists.FindPublishedAsync(code, year, ct);
        if (proposal.RequiresChecklist == false)
        {
            current?.Retire();
            return;
        }
        if (proposal.RequiresChecklist != true || proposal.Items == null)
            throw WorkflowErrors.ChecklistChanged();
        var latest = await checklists.FindLatestForUpdateAsync(code, year, ct);
        var next = ReviewChecklist.SaveDraft(
            latest,
            code,
            year,
            proposal.Items,
            proposal.SubmittedBy!.Value,
            now,
            newVersion: true
        );
        next.Publish(current, checker, now);
        checklists.Add(next);
        version.BindChecklist(next);
    }
}
