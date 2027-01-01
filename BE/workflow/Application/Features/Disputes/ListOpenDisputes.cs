using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.Disputes;

/// <summary>The admin queue of open disputes, or with Closed the decided and withdrawn ones.</summary>
public sealed record ListOpenDisputesQuery(bool Closed = false, Guid? StaffId = null);

/// <summary>
/// Open disputes earliest decision deadline first, each flagged when its window has passed; closed ones most
/// recently closed first, never flagged.
/// </summary>
public sealed class ListOpenDisputesHandler(IReviewDisputeRepository disputes, TimeProvider clock)
    : IQueryHandler<ListOpenDisputesQuery, AdminDisputeResponse[]>
{
    public async Task<AdminDisputeResponse[]> HandleAsync(
        ListOpenDisputesQuery query,
        CancellationToken ct
    )
    {
        var now = clock.GetUtcNow();
        var listed = await disputes.ListAsync(!query.Closed, ct);
        var rows = new List<AdminDisputeResponse>(listed.Count);
        foreach (var x in listed)
        {
            var mine =
                !query.Closed
                && query.StaffId is not null
                && x.Dispute.AssignedStaffId == query.StaffId;
            var summary = DisputeResponse.From(x.Dispute);
            if (!mine)
            {
                summary = summary with
                {
                    Description = "",
                    ExpertStatement = null,
                    ResolutionNote = null,
                };
            }
            rows.Add(
                new AdminDisputeResponse(
                    x.Case.Id.ToString(),
                    mine ? x.Case.RequesterEmail : null,
                    mine ? x.Case.RequesterUserId.ToString() : "",
                    mine ? x.Case.ExpertProfileId.ToString() : "",
                    mine ? x.Case.Fee : 0,
                    mine ? x.Case.PlatformFeePct : (short)0,
                    mine ? x.Case.Result : null,
                    mine ? x.Case.ReviewSummary : null,
                    !query.Closed && now > x.Dispute.DecideBy,
                    summary,
                    AssignedToMe: mine,
                    IfUpheld: mine && !query.Closed
                        ? x.Case.DisputeSplit(x.Dispute, ReviewCase.DisputeUpheldRefundPct)
                        : null,
                    IfRejected: mine && !query.Closed ? x.Case.DisputeSplit(x.Dispute, 0) : null
                )
            );
        }
        return [.. rows];
    }
}
