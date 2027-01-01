using Caps.Workflow.Application.Features.Documents;
using static Caps.Workflow.Application.Features.Documents.DocumentErasure;

namespace Caps.Workflow.Application.Abstractions.Documents;

/// <summary>Operations for authenticated document erasure requests and case-scoped holds.</summary>
public interface IBusinessErasure
{
    Task<bool> CanDeleteDirectlyAsync(Guid documentId, Guid actorId, CancellationToken ct);
    Task DeletePersonalAsync(Guid documentId, Guid actorId, CancellationToken ct);
    Task<bool> IsExportBlockedAsync(Guid documentId, Guid versionId, CancellationToken ct);
    Task<bool> HasCaseHoldAsync(Guid caseId, CancellationToken ct);
    Task<DraftRetention> DraftAsync(
        Guid documentId,
        Guid actorId,
        bool renew,
        CancellationToken ct
    );
    Task<Request> SubmitAsync(Guid documentId, Guid actorId, CancellationToken ct);
    Task<Request> ReadAsync(Guid documentId, Guid actorId, CancellationToken ct);
    Task<Request> RetryAsync(Guid documentId, Guid actorId, CancellationToken ct);
    Task ProposeAsync(
        Guid caseId,
        Guid holdId,
        Guid actorId,
        bool emergency,
        string? reason,
        CancellationToken ct
    );
    Task DecideAsync(Guid caseId, Guid holdId, Guid actorId, bool release, CancellationToken ct);
    Task RenewAsync(Guid caseId, Guid holdId, Guid actorId, string reason, CancellationToken ct);
    Task<IReadOnlyList<HoldWork>> ListHoldWorkAsync(Guid actorId, CancellationToken ct);
    Task<D03Retention.Preview> PreviewRetentionAsync(
        Guid actorId,
        Guid? documentId,
        IReadOnlyList<D03Retention.Basis> bases,
        bool restrictionsCleared,
        CancellationToken ct
    );
    Task<(Request Request, ExternalLocation[] Absent, bool CaseFileOpened)> ReadExternalScopeAsync(
        Guid documentId, Guid actorId, CancellationToken ct
    );
    Task<Guid[]> DueRetriesAsync(CancellationToken ct);
    Task<Request?> RetryScheduledAsync(Guid documentId, CancellationToken ct);
}
