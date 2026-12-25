using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.Features.Disputes;

/// <summary>Requests the audit retention hold decision for a single review case.</summary>
public sealed record GetDisputeAuditHoldQuery(Guid CaseId, bool ExplicitHold);

/// <summary>Checks the authoritative dispute status. An unresolved case ID cannot release a hold.</summary>
public sealed class GetDisputeAuditHoldHandler(
    IReviewDisputeRepository disputes,
    IEnumerable<IBusinessErasure>? erasureRequests = null
) : IQueryHandler<GetDisputeAuditHoldQuery, bool>
{
    public async Task<bool> HandleAsync(GetDisputeAuditHoldQuery query, CancellationToken ct)
    {
        if (query.ExplicitHold)
        {
            return true;
        }

        var dispute = await disputes.FindByCaseAsync(query.CaseId, ct);
        if (dispute?.Status is not (ReviewDispute.Resolved or ReviewDispute.Withdrawn))
            return true;

        return erasureRequests?.SingleOrDefault() is { } erasure
            && await erasure.HasCaseHoldAsync(query.CaseId, ct);
    }
}
