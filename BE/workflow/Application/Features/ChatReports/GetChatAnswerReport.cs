using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain.Exceptions;

namespace Caps.Workflow.Application.Features.ChatReports;

/// <summary>One report with its conversation snapshot.</summary>
public sealed record GetChatAnswerReportQuery(Guid ReportId);

/// <summary>Loads a report for the admin detail view.</summary>
public sealed class GetChatAnswerReportHandler(IChatAnswerReportRepository reports)
    : IQueryHandler<GetChatAnswerReportQuery, ChatAnswerReportDetail>
{
    public async Task<ChatAnswerReportDetail> HandleAsync(
        GetChatAnswerReportQuery query,
        CancellationToken ct
    )
    {
        var report =
            await reports.FindAsync(query.ReportId, ct)
            ?? throw WorkflowErrors.ChatReportNotFound();
        return ChatAnswerReportDetail.From(report);
    }
}
