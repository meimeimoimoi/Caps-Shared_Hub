using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.Templates;

/// <summary>Shows (activates) or hides (deactivates) a template for users.</summary>
public sealed record SetTemplateActiveCommand(Guid TemplateId, bool Active);

/// <summary>
/// Hides or shows the template; activating one that was never published also publishes its draft,
/// since users only see published versions.
/// </summary>
public sealed class SetTemplateActiveHandler(
    ITemplateRepository templates,
    IUnitOfWork unitOfWork,
    IObjectStorage storage,
    ITemplateFileInspector inspector
) : ICommandHandler<SetTemplateActiveCommand>
{
    public async Task HandleAsync(SetTemplateActiveCommand command, CancellationToken ct)
    {
        // Every template is saved with a version, so no version means no template
        var latest =
            await templates.FindLatestVersionAsync(command.TemplateId, ct)
            ?? throw WorkflowErrors.TemplateNotFound();
        if (command.Active)
        {
            var published = await templates.FindPublishedVersionAsync(command.TemplateId, ct);
            var shown = published ?? latest;
            if (published is not null)
                Domain.Workspace.TemplateFields.Parse(published.FieldSchema);
            if (published is null && latest.Status != Domain.Workspace.TemplateVersionStatus.Draft)
            {
                throw WorkflowErrors.TemplateNoDraft();
            }
            if (shown.FileKey is { } fileKey)
            {
                _ = await inspector.InspectAsync(
                    token => TemplateFileReader.ReadAsync(storage, fileKey, token),
                    ct
                );
            }
            if (published is null)
            {
                latest.Publish(null);
            }
        }
        latest.Template.SetActive(command.Active);
        await unitOfWork.SaveChangesAsync(ct);
    }
}
