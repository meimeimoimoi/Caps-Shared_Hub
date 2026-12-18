using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;

namespace Caps.Workflow.Application.Features.Disputes;

public sealed record GetDisputeAuditScopeQuery(Guid StaffId);

public sealed class GetDisputeAuditScopeHandler(IAssignedDisputeLookup assignments)
    : IQueryHandler<GetDisputeAuditScopeQuery, Guid[]>
{
    public Task<Guid[]> HandleAsync(GetDisputeAuditScopeQuery query, CancellationToken ct) =>
        assignments.ListOpenCaseIdsAsync(query.StaffId, ct);
}
