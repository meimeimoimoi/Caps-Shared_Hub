using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Features.Templates;

/// <summary>The template library users pick from.</summary>
/// <param name="IncludeSuspended">Also the suspended ones: no new draft is made from them, but a document of that kind can still be reviewed.</param>
public sealed record ListTemplatesQuery(bool IncludeSuspended = false);

/// <summary>Lists templates that have a published version; suspended ones only when asked for.</summary>
public sealed class ListTemplatesHandler(
    ITemplateRepository templates,
    IReviewChecklistRepository checklists
) : IQueryHandler<ListTemplatesQuery, TemplateSummaryResponse[]>
{
    public async Task<TemplateSummaryResponse[]> HandleAsync(
        ListTemplatesQuery query,
        CancellationToken ct
    )
    {
        if (!query.IncludeSuspended)
        {
            var versions = await templates.ListPublishedAsync(ct);
            return versions.Select(x => TemplateSummaryResponse.From(x.Template, x)).ToArray();
        }
        var all = await templates.ListWithVersionsAsync(ct);
        var lists = await checklists.ListAsync(publishedOnly: true, ct);
        return (
            from template in all
            from version in template.Versions
            where version.Status == TemplateVersionStatus.Published
            let open = template.OpenTaxYears(lists)
            select TemplateSummaryResponse.From(template, version) with
            {
                OpenTaxYears = open,
                FilingYears = open.Where(template.AsksFiling).ToArray(),
            }
        ).ToArray();
    }
}
