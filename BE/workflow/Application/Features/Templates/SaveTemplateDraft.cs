using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Features.Templates;

/// <summary>An admin's template, identified by its code, with the field schema and tax year of its next version.</summary>
public sealed record SaveTemplateDraftCommand(
    Guid UserId,
    string? Code,
    string? Name,
    string? Description,
    string? FieldSchema,
    int? TaxYear = null,
    string? LegalMetadata = null,
    Guid? ExpectedRevision = null,
    string[]? ExpertFields = null,
    bool? RequiresChecklist = null,
    ChecklistItem[]? Items = null,
    bool KeepFile = false,
    bool? AsksFiling = null
);

/// <summary>Creates the template on first use, then saves the schema into its draft version.</summary>
public sealed class SaveTemplateDraftHandler(
    ITemplateRepository templates,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<SaveTemplateDraftCommand, TemplateVersionResponse>
{
    public async Task<TemplateVersionResponse> HandleAsync(
        SaveTemplateDraftCommand command,
        CancellationToken ct
    )
    {
        var now = clock.GetUtcNow();
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var template = await templates.FindByCodeAsync(command.Code?.Trim() ?? "", ct);
        if (template == null)
        {
            template = Template.Create(command.Code, command.Name, command.Description, now);
            templates.Add(template);
        }
        else
        {
            await templates.LockAsync(template.Id, ct);
        }

        var latest = await templates.FindLatestVersionAsync(template.Id, ct);
        if (latest == null && command.ExpectedRevision != null)
            throw WorkflowErrors.TemplateChanged();
        latest?.CheckRevision(command.ExpectedRevision);
        var previous = latest?.Proposal;
        var version = TemplateVersion.SaveDraft(
            template,
            latest,
            command.FieldSchema,
            command.UserId,
            now,
            command.TaxYear,
            command.LegalMetadata,
            command.KeepFile
        );
        version.Configure(
            command.Name,
            command.Description,
            command.ExpertFields ?? previous?.ExpertFields ?? template.ExpertFields,
            command.RequiresChecklist ?? previous?.RequiresChecklist,
            command.RequiresChecklist is null ? previous?.Items : command.Items,
            command.UserId,
            now,
            command.AsksFiling ?? previous?.AsksFiling
        );
        if (version != latest)
            templates.Add(version);
        try
        {
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch (UniqueConstraintException)
        {
            throw WorkflowErrors.TemplateChanged();
        }
        return TemplateVersionResponse.From(version);
    }
}
