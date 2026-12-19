using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.Templates;

/// <summary>The expert fields a reviewer of one document type must hold, set by a system administrator.</summary>
public sealed record SetTemplateExpertFieldsCommand(string DocumentType, string[]? Fields);

/// <summary>Replaces the template's fields; bookings sent from now on are checked against them.</summary>
public sealed class SetTemplateExpertFieldsHandler(
    ITemplateRepository templates,
    IUnitOfWork unitOfWork
) : ICommandHandler<SetTemplateExpertFieldsCommand>
{
    public async Task HandleAsync(SetTemplateExpertFieldsCommand command, CancellationToken ct)
    {
        var template =
            await templates.FindByCodeAsync(command.DocumentType, ct)
            ?? throw WorkflowErrors.TemplateNotFound();
        template.SetExpertFields(command.Fields);
        await unitOfWork.SaveChangesAsync(ct);
    }
}
