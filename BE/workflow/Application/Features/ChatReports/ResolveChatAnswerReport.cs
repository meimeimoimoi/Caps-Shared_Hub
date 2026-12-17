using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain.Exceptions;

namespace Caps.Workflow.Application.Features.ChatReports;

/// <summary>A system admin decides a report: CONFIRMED or NOT_AN_ERROR, with an optional reply.</summary>
public sealed record ResolveChatAnswerReportCommand(
    Guid AdminId,
    Guid ReportId,
    string? Status,
    string? Reply
);

/// <summary>Resolves an open report once.</summary>
public sealed class ResolveChatAnswerReportHandler(
    IChatAnswerReportRepository reports,
    IChatReportEvents reportEvents,
    IUnitOfWork unitOfWork,
    TimeProvider clock
) : ICommandHandler<ResolveChatAnswerReportCommand, ChatAnswerReportDetail>
{
    public async Task<ChatAnswerReportDetail> HandleAsync(
        ResolveChatAnswerReportCommand command,
        CancellationToken ct
    )
    {
        var report =
            await reports.FindAsync(command.ReportId, ct)
            ?? throw WorkflowErrors.ChatReportNotFound();
        report.Resolve(command.AdminId, command.Status, command.Reply, clock.GetUtcNow());
        await reportEvents.ResolvedAsync(report, ct);
        await unitOfWork.SaveChangesAsync(ct);
        return ChatAnswerReportDetail.From(report);
    }
}
