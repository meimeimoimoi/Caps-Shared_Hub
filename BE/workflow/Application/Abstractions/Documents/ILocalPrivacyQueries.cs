namespace Caps.Workflow.Application.Abstractions.Documents;

/// <summary>Reads the local request queue and policy impact without running maintenance.</summary>
public interface ILocalPrivacyQueries
{
    Task<object> DashboardAsync(CancellationToken ct);
    Task<IReadOnlyList<Features.Documents.PrivacyPolicy.Sample>> InventoryAsync(
        string key,
        CancellationToken ct
    );
}
