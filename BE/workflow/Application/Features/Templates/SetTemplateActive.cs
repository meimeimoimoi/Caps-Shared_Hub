using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.Templates;

/// <summary>Shows (activates) or hides (deactivates) a template for users.</summary>
public sealed record SetTemplateActiveCommand(Guid TemplateId, bool Active);

/// <summary>Only an already released template may be reactivated.</summary>
public sealed class SetTemplateActiveHandler(
    ITemplateRepository templates,
    IUnitOfWork unitOfWork,
    IObjectStorage storage,
    ITemplateFileInspector inspector,
    ITemplateApprovalEvents events,
    TimeProvider clock
) : ICommandHandler<SetTemplateActiveCommand>
{
    public async Task HandleAsync(SetTemplateActiveCommand command, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        await templates.LockAsync(command.TemplateId, ct);
        var published =
            await templates.FindPublishedVersionAsync(command.TemplateId, ct)
            ?? throw WorkflowErrors.TemplateChanged();
        // Prod 22/12: a template shown again must meet the current AI source and file rules
        if (command.Active)
        {
            Domain.Workspace.TemplateFields.Parse(published.FieldSchema);
            if (published.FileKey is { } fileKey)
            {
                _ = await inspector.InspectAsync(
                    token => TemplateFileReader.ReadAsync(storage, fileKey, token),
                    ct
                );
            }
        }
        var changed = published.Template.IsActive != command.Active;
        published.Template.SetActive(command.Active);
        // Experts who take the type hear that bookings stopped or started again, once per real change
        if (changed)
        {
            events.ActiveChanged(published, clock.GetUtcNow());
        }
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }
}
