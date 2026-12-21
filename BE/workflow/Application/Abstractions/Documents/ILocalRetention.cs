namespace Caps.Workflow.Application.Abstractions.Documents;

/// <summary>Fixture-only maintenance and minimal operational receipts.</summary>
public interface ILocalRetention
{
    Task<IReadOnlyList<Features.Documents.PrivacyPolicy.Sample>> InventoryAsync(
        string key,
        CancellationToken ct
    );
    Task<bool> WithinDownloadWindowAsync(Guid caseId, CancellationToken ct);
    Task<Stream?> LoadSnapshotAsync(
        Caps.Workflow.Domain.Workspace.DocumentVersion version,
        Guid owner,
        bool includeFile,
        CancellationToken ct
    );
    Task SweepAsync(CancellationToken ct);
    Task SweepClosingDraftsAsync(Guid subject, CancellationToken ct);
    Task<object> DashboardAsync(CancellationToken ct);
    Task<object> NoticesAsync(Guid userId, CancellationToken ct);
}
