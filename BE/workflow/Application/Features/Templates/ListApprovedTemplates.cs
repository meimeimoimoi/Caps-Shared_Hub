using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Features.Templates;

/// <summary>Versions a system admin approved, the one in use and the replaced ones.</summary>
public sealed record ListApprovedTemplatesQuery;

/// <summary>Lists approved versions, newest decision first; versions released before the approval step have no decision.</summary>
public sealed class ListApprovedTemplatesHandler(ITemplateRepository templates)
    : IQueryHandler<ListApprovedTemplatesQuery, ApprovedTemplateResponse[]>
{
    public async Task<ApprovedTemplateResponse[]> HandleAsync(
        ListApprovedTemplatesQuery query,
        CancellationToken ct
    )
    {
        var all = await templates.ListWithVersionsAsync(ct);
        return all.SelectMany(t =>
                t.Versions.Where(v =>
                        v.Status
                            is TemplateVersionStatus.Published
                                or TemplateVersionStatus.Deprecated
                        && v.Proposal?.DecidedAt != null
                    )
                    .Select(v => ApprovedTemplateResponse.From(t, v))
            )
            .OrderByDescending(x => x.DecidedAt)
            .ToArray();
    }
}
