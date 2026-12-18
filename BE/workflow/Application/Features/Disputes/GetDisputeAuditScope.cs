using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;

namespace Caps.Workflow.Application.Features.Disputes;

/// <summary>Requests the dispute case IDs that a staff member may inspect for audit review.</summary>
public sealed record GetDisputeAuditScopeQuery(Guid StaffId);

/// <summary>Reads the staff member's current audit scope from dispute assignments.</summary>
public sealed class GetDisputeAuditScopeHandler(IAssignedDisputeLookup assignments)
    : IQueryHandler<GetDisputeAuditScopeQuery, Guid[]>
{
    public Task<Guid[]> HandleAsync(GetDisputeAuditScopeQuery query, CancellationToken ct) =>
        assignments.ListOpenCaseIdsAsync(query.StaffId, ct);
}
