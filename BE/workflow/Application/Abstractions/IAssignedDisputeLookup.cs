namespace Caps.Workflow.Application.Abstractions;

/// <summary>Looks up dispute cases assigned to an investigator.</summary>
public interface IAssignedDisputeLookup
{
    Task<Guid[]> ListOpenCaseIdsAsync(Guid staffId, CancellationToken ct);
}
