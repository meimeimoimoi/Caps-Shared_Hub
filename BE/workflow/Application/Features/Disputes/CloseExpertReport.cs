using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain;

namespace Caps.Workflow.Application.Features.Disputes;

/// <summary>Staff close a report with what they did.</summary>
public sealed record CloseExpertReportCommand(
    Guid StaffId,
    Guid ReviewCaseId,
    Guid ReportId,
    string? Outcome
);

/// <summary>Closes one report of the case with the staff member's outcome; it can be closed once.</summary>
public sealed class CloseExpertReportHandler(
    IExpertReportRepository reports,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<CloseExpertReportCommand, ExpertReportResponse>
{
    public async Task<ExpertReportResponse> HandleAsync(
        CloseExpertReportCommand command,
        CancellationToken ct
    )
    {
        var report =
            await reports.FindAsync(command.ReviewCaseId, command.ReportId, ct)
            ?? throw WorkflowErrors.ExpertReportNotFound();
        report.Close(command.StaffId, command.Outcome, clock.GetUtcNow());
        await unitOfWork.SaveChangesAsync(ct);
        return ExpertReportResponse.From(report);
    }
}
