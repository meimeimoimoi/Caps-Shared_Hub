using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;

namespace Caps.Workflow.Application.Features.Disputes;

/// <summary>The open reports about experts, or the closed ones.</summary>
public sealed record ListExpertReportsQuery(bool Closed);

/// <summary>Lists the reports for the admin queue, at most 200.</summary>
public sealed class ListExpertReportsHandler(IExpertReportRepository reports)
    : IQueryHandler<ListExpertReportsQuery, ExpertReportResponse[]>
{
    public async Task<ExpertReportResponse[]> HandleAsync(
        ListExpertReportsQuery query,
        CancellationToken ct
    )
    {
        var rows = await reports.ListAsync(!query.Closed, ct);
        return
        [
            .. rows.Select(x => ExpertReportResponse.From(x.Report, x.Case.RefundableBy(x.Report))),
        ];
    }
}
