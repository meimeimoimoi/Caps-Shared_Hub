using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Checklists;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Features.Templates;

/// <summary>One checker decision on a specific submission.</summary>
public sealed record DecideTemplateCommand(
    Guid UserId,
    Guid TemplateId,
    Guid ExpectedRevision,
    string Decision,
    string? Reason
);

/// <summary>Release the approved form and its papers together, or return it with a reason.</summary>
public sealed class DecideTemplateHandler(
    ITemplateRepository templates,
    IReviewChecklistRepository checklists,
    IUnitOfWork unitOfWork,
    ITemplateApprovalEvents events,
    TimeProvider clock,
    IObjectStorage storage,
    ITemplateFileInspector inspector
) : ICommandHandler<DecideTemplateCommand, TemplateVersionResponse>
{
    public async Task<TemplateVersionResponse> HandleAsync(
        DecideTemplateCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        await templates.LockAsync(command.TemplateId, ct);
        var version =
            await templates.FindLatestVersionAsync(command.TemplateId, ct)
            ?? throw WorkflowErrors.TemplateNotFound();
        // Prod 22/12: the stored file is inspected again before it is released
        if (command.Decision == "APPROVE" && version.FileKey is { } fileKey)
        {
            _ = await inspector.InspectAsync(
                token => TemplateFileReader.ReadAsync(storage, fileKey, token),
                ct
            );
        }
        var current = await templates.FindPublishedVersionAsync(command.TemplateId, ct);
        var now = clock.GetUtcNow();
        version.Decide(
            command.UserId,
            command.ExpectedRevision,
            command.Decision,
            command.Reason,
            current,
            now
        );
        if (version.Status == TemplateVersionStatus.Published)
            await PublishReviewChecklist.ApplyAsync(version, checklists, command.UserId, now, ct);
        events.Record(version, command.UserId, now);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return TemplateVersionResponse.From(version);
    }
}
