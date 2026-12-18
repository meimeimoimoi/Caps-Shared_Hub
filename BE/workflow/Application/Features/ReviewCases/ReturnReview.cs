using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>The expert hands an accepted case back without fault, with a listed reason and the details.</summary>
public sealed record ReturnReviewCommand(
    Guid UserId,
    Guid ReviewCaseId,
    string? ReasonCode,
    string? Detail
);

/// <summary>
/// Closes the case, refunds the client in full and frees the slot, without a violation. Every return from
/// ReturnAbuseCount on within ReturnAbuseDays also files a system report, so staff see experts who accept only
/// to read the files.
/// </summary>
public sealed class ReturnReviewHandler(
    IReviewCaseRepository cases,
    IExpertReportRepository reports,
    IEscrows escrows,
    IExpertSlots slots,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IExpertContacts experts
) : ICommandHandler<ReturnReviewCommand, ReviewCaseResponse>
{
    public async Task<ReviewCaseResponse> HandleAsync(
        ReturnReviewCommand command,
        CancellationToken ct
    )
    {
        await using var tx = await unitOfWork.BeginTransactionAsync(ct);
        var reviewCase =
            await cases.FindForUpdateAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();

        if (reviewCase.ExpertUserId != command.UserId)
        {
            throw WorkflowErrors.ReviewCaseNotFound();
        }

        var now = clock.GetUtcNow();
        var returned = reviewCase.ReturnAccepted(
            reviewCase.ExpertProfileId,
            command.UserId,
            command.ReasonCode,
            command.Detail,
            now
        );
        // Money and slot before saving: if either call fails the case keeps running and the expert can retry
        await escrows.RefundAsync(reviewCase.Id, ct);
        await slots.ReleaseAsync(reviewCase.ExpertProfileId, reviewCase.Id, ct);
        cases.AddHistory(returned);
        await events.StatusChangedAsync(reviewCase, returned, ct);
        var earlier = await reports.CountReturnsAsync(
            command.UserId,
            now.AddDays(-ReviewCase.ReturnAbuseDays),
            ct
        );
        // A case holds one report (unique index): when the client already filed one, staff look at this case anyway
        if (
            earlier + 1 >= ReviewCase.ReturnAbuseCount
            && await reports.FindByCaseAsync(reviewCase.Id, ct) is null
        )
        {
            var report = reviewCase.ReportReturns(earlier + 1, now);
            reports.Add(report);
            var (name, email) = await experts.FindAsync(reviewCase.ExpertProfileId, ct);
            await events.ExpertReportedAsync(reviewCase, report, name, email, ct);
        }
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ReviewCaseResponse.From(reviewCase, command.UserId);
    }
}
