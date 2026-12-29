using Caps.Expert.Application.Abstractions;
using Caps.Expert.Domain.Applications;
using Microsoft.EntityFrameworkCore;

namespace Caps.Expert.Infrastructure.Persistence;

public sealed class IdentityHoldRepository(ExpertDbContext db) : IIdentityHoldRepository
{
    public async Task<IReadOnlyList<IdentityDocumentHold>> HistoryAsync(
        Guid applicationId,
        CancellationToken ct
    ) =>
        await (
            from hold in db.IdentityDocumentHolds.AsNoTracking()
            join doc in db.IdentityDocuments on hold.DocumentId equals doc.Id
            where doc.ApplicationId == applicationId
            orderby hold.PlacedAt descending
            select hold
        ).ToListAsync(ct);

    public Task<IdentityDocumentHold?> ActiveAsync(
        Guid documentId,
        string caseCode,
        CancellationToken ct
    ) =>
        db.IdentityDocumentHolds.SingleOrDefaultAsync(
            x => x.DocumentId == documentId && x.CaseCode == caseCode && x.ReleasedAt == null,
            ct
        );

    public void Add(IdentityDocumentHold hold) => db.IdentityDocumentHolds.Add(hold);
}
