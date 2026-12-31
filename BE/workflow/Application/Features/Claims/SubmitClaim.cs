using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.Claims;

/// <summary>The client claims damage, with the tax authority's document.</summary>
public sealed record SubmitClaimCommand(
    Guid UserId,
    Guid ReviewCaseId,
    string? Description,
    ClaimAmounts Amounts,
    string? FileName,
    byte[] Content
);

/// <summary>Stores the document and the claim together; a failed save removes the stored bytes.</summary>
public sealed class SubmitClaimHandler(
    IReviewCaseRepository cases,
    ICompensationClaimRepository claims,
    IReviewAttachmentRepository attachments,
    IObjectStorage storage,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    WorkCalendar? calendar = null,
    IFileActivity? activity = null
) : ICommandHandler<SubmitClaimCommand, ClaimResponse>
{
    public async Task<ClaimResponse> HandleAsync(SubmitClaimCommand command, CancellationToken ct)
    {
        // The row lock keeps a double click from sending two claims
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        var (claim, document, history) = reviewCase.SubmitClaim(
            command.UserId,
            command.Description,
            command.Amounts,
            command.FileName,
            command.Content,
            await claims.FindLatestAsync(reviewCase.Id, ct),
            clock.GetUtcNow(),
            await cases.FindLastStatusAtAsync(reviewCase.Id, ct),
            await claims.CountRejectedAsync(reviewCase.Id, ct)
        );
        await storage.PutCheckedAsync(
            document.FileUrl,
            command.Content,
            document.ContentType,
            command.UserId,
            reviewCase.Id,
            document.Id,
            true,
            activity,
            ct
        );
        try
        {
            attachments.Add(document);
            claims.Add(claim);
            cases.AddHistory(history);
            await events.StatusChangedAsync(reviewCase, history, ct);
            await unitOfWork.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch
        {
            // Nothing points at the stored bytes any more
            await storage.DeleteQuietlyAsync(document.FileUrl);
            throw;
        }
        return ClaimResponse.From(claim, calendar);
    }
}
