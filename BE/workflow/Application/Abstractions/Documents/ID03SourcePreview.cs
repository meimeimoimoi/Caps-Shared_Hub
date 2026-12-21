using Caps.Workflow.Application.Features.Documents;

namespace Caps.Workflow.Application.Abstractions.Documents;

/// <summary>Reads authoritative metadata for a local D03 review.</summary>
public interface ID03SourcePreview
{
    Task<DateTimeOffset?> SettlementAsync(Guid caseId, CancellationToken ct);
    Task<D03SourceEvidence.Result> ReadAsync(
        Guid documentId,
        Guid actorId,
        D03SourceEvidence.Selection selection,
        CancellationToken ct
    );
}
