namespace Caps.Workflow.Application.Abstractions;

/// <summary>Reads the open disputes currently assigned to a staff member.</summary>
public interface IAssignedDisputeLookup
{
    Task<Guid[]> ListOpenCaseIdsAsync(Guid staffId, CancellationToken ct);
}
