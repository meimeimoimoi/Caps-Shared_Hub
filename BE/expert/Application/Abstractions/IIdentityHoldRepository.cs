using Caps.Expert.Domain.Applications;

namespace Caps.Expert.Application.Abstractions;

/// <summary>Case history and active holds bound to one EV-01 version.</summary>
public interface IIdentityHoldRepository
{
    Task<IReadOnlyList<IdentityDocumentHold>> HistoryAsync(
        Guid applicationId,
        CancellationToken ct
    );
    Task<IdentityDocumentHold?> ActiveAsync(Guid documentId, string caseCode, CancellationToken ct);
    void Add(IdentityDocumentHold hold);
}
