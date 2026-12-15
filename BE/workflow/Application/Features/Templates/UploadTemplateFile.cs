using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.Templates;

/// <summary>An admin uploads the sample Word file of a template's draft version.</summary>
public sealed record UploadTemplateFileCommand(Guid TemplateId, byte[] Content);

/// <summary>Stores the file, then points the draft at it; a failed save removes the new bytes, a good one the old.</summary>
public sealed class UploadTemplateFileHandler(
    ITemplateRepository templates,
    IObjectStorage storage,
    IUnitOfWork unitOfWork,
    ITemplateFileInspector inspector
) : ICommandHandler<UploadTemplateFileCommand, TemplateVersionResponse>
{
    public async Task<TemplateVersionResponse> HandleAsync(
        UploadTemplateFileCommand command,
        CancellationToken ct
    )
    {
        // Every template is saved with a version, so no version means no template
        var draft =
            await templates.FindLatestVersionAsync(command.TemplateId, ct)
            ?? throw WorkflowErrors.TemplateNotFound();
        if (draft.Status != Domain.Workspace.TemplateVersionStatus.Draft)
        {
            throw WorkflowErrors.TemplateNoDraft();
        }
        var content = await inspector.InspectAsync(_ => Task.FromResult(command.Content), ct);
        var previous = draft.AttachFile(content);

        await storage.PutAsync(draft.FileKey!, content, ReviewAttachment.Docx, ct);
        try
        {
            await unitOfWork.SaveChangesAsync(ct);
        }
        catch
        {
            // Nothing points at the stored bytes any more
            await storage.DeleteQuietlyAsync(draft.FileKey!);
            throw;
        }
        if (previous != null)
        {
            await storage.DeleteQuietlyAsync(previous);
        }
        return TemplateVersionResponse.From(draft);
    }
}
