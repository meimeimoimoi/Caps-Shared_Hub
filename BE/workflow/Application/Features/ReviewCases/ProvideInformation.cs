using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>The client answers the expert's open question.</summary>
public sealed record ProvideInformationCommand(Guid UserId, Guid ReviewCaseId, string? Message);

/// <summary>Resumes the review; the delivery deadline moves back by the time spent waiting.</summary>
public sealed class ProvideInformationHandler(
    IReviewCaseRepository cases,
    IInfoRequestRepository infoRequests,
    IReviewAttachmentRepository attachments,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    WorkCalendar? calendar = null
) : ICommandHandler<ProvideInformationCommand, ReviewCaseResponse>
{
    public async Task<ReviewCaseResponse> HandleAsync(
        ProvideInformationCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        reviewCase.EnsureRequester(command.UserId);
        var request =
            await infoRequests.FindOpenForUpdateAsync(reviewCase.Id, ct)
            ?? throw WorkflowErrors.InfoRequestClosed();
        var sentFiles = (await attachments.ListAsync(reviewCase.Id, ct)).Any(x =>
            x.UploadedBy == command.UserId && x.UploadedAt >= request.CreatedAt
        );

        var resumed = reviewCase.ProvideInformation(
            request,
            command.UserId,
            command.Message,
            clock.GetUtcNow(),
            calendar,
            sentFiles
        );
        cases.AddHistory(resumed);
        await events.StatusChangedAsync(reviewCase, resumed, ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ReviewCaseResponse.From(reviewCase, command.UserId);
    }
}
