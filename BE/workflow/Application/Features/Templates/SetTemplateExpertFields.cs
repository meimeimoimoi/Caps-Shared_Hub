using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.Templates;

/// <summary>Submit exactly the configuration the maker previewed.</summary>
public sealed record SubmitTemplateCommand(Guid UserId, Guid TemplateId, Guid ExpectedRevision);

/// <summary>Freeze the entire version until a checker decides.</summary>
public sealed class SubmitTemplateHandler(
    ITemplateRepository templates,
    IUnitOfWork unitOfWork,
    ITemplateApprovalEvents events,
    TimeProvider clock
) : ICommandHandler<SubmitTemplateCommand, TemplateVersionResponse>
{
    public async Task<TemplateVersionResponse> HandleAsync(
        SubmitTemplateCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        await templates.LockAsync(command.TemplateId, ct);
        var version =
            await templates.FindLatestVersionAsync(command.TemplateId, ct)
            ?? throw WorkflowErrors.TemplateNotFound();
        var now = clock.GetUtcNow();
        version.Submit(command.UserId, command.ExpectedRevision, now);
        events.Record(version, command.UserId, now);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return TemplateVersionResponse.From(version);
    }
}
