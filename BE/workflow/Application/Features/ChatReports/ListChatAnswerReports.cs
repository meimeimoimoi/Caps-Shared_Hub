using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;

namespace Caps.Workflow.Application.Features.ChatReports;

/// <summary>The open reports or the resolved ones, optionally only those with one reason (OTHER included).</summary>
public sealed record ListChatAnswerReportsQuery(bool Resolved, string? Reason);

/// <summary>Lists reports for the admin queue, at most 200.</summary>
public sealed class ListChatAnswerReportsHandler(IChatAnswerReportRepository reports)
    : IQueryHandler<ListChatAnswerReportsQuery, ChatAnswerReportSummary[]>
{
    public async Task<ChatAnswerReportSummary[]> HandleAsync(
        ListChatAnswerReportsQuery query,
        CancellationToken ct
    )
    {
        var reason = string.IsNullOrWhiteSpace(query.Reason) ? null : query.Reason.Trim();
        var rows = await reports.ListAsync(!query.Resolved, reason, ct);
        return [.. rows.Select(ChatAnswerReportSummary.From)];
    }
}
