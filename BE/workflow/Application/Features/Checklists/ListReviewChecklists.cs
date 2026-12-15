using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;

namespace Caps.Workflow.Application.Features.Checklists;

/// <summary>Checklists by document type and tax year: clients see published ones, admins every version.</summary>
public sealed record ListReviewChecklistsQuery(bool PublishedOnly);

/// <summary>Lists the checklists with their rows.</summary>
public sealed class ListReviewChecklistsHandler(
    IReviewChecklistRepository checklists,
    ITemplateRepository templates
) : IQueryHandler<ListReviewChecklistsQuery, ReviewChecklistResponse[]>
{
    public async Task<ReviewChecklistResponse[]> HandleAsync(
        ListReviewChecklistsQuery query,
        CancellationToken ct
    )
    {
        var all = await checklists.ListAsync(query.PublishedOnly, ct);
        var names = (await templates.ListWithVersionsAsync(ct)).ToDictionary(
            x => x.Code,
            x => x.Name
        );
        return all.Select(x =>
                ReviewChecklistResponse.From(x, names.GetValueOrDefault(x.DocumentType))
            )
            .ToArray();
    }
}
