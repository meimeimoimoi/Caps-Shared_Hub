using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.ReviewCases;

/// <summary>The client reports the expert of their case for suspected fraud or abuse.</summary>
public sealed record ReportExpertCommand(Guid UserId, Guid ReviewCaseId, string? Reason);

/// <summary>Records the report once per case and emails the operations inbox through the outbox.</summary>
public sealed class ReportExpertHandler(
    IReviewCaseRepository cases,
    IExpertReportRepository reports,
    IReviewCaseEvents events,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    IExpertContacts experts
) : ICommandHandler<ReportExpertCommand>
{
    public async Task HandleAsync(ReportExpertCommand command, CancellationToken ct)
    {
        var reviewCase =
            await cases.FindAsync(command.ReviewCaseId, ct)
            ?? throw WorkflowErrors.ReviewCaseNotFound();
        var report = reviewCase.ReportExpert(command.UserId, command.Reason, clock.GetUtcNow());
        // The unique index is the last guard; this gives the client a readable error first
        if (await reports.ExistsAsync(reviewCase.Id, command.UserId, ct))
        {
            throw WorkflowErrors.ExpertAlreadyReported();
        }
        reports.Add(report);
        var (name, email) = await experts.FindAsync(reviewCase.ExpertProfileId, ct);
        await events.ExpertReportedAsync(reviewCase, report, name, email, ct);
        await unitOfWork.SaveChangesAsync(ct);
    }
}
