namespace Caps.Workflow.Application.Abstractions;

public interface IAssignedDisputeLookup
{
    Task<Guid[]> ListOpenCaseIdsAsync(Guid staffId, CancellationToken ct);
}
