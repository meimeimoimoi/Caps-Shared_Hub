using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.Attachments;

/// <summary>The client removes a file they have not sent yet (a draft answer to the expert's question).</summary>
public sealed record RemoveAttachmentCommand(Guid UserId, Guid ReviewCaseId, Guid AttachmentId);

/// <summary>Removes the record first, then the stored bytes, so a failed save never leaves a row without its file.</summary>
public sealed class RemoveAttachmentHandler(
    IReviewCaseRepository cases,
    IReviewAttachmentRepository attachments,
    IObjectStorage storage,
    IUnitOfWork unitOfWork
) : ICommandHandler<RemoveAttachmentCommand>
{
    public async Task HandleAsync(RemoveAttachmentCommand command, CancellationToken ct)
    {
        // The case row lock orders this against "send answer", so a file cannot go out and be removed at once
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        var attachment =
            await attachments.FindAsync(reviewCase.Id, command.AttachmentId, ct)
            ?? throw WorkflowErrors.AttachmentNotFound();
        reviewCase.EnsureAttachmentRemovable(command.UserId, attachment);
        attachments.Remove(attachment);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        await storage.DeleteQuietlyAsync(attachment.FileUrl);
    }
}
