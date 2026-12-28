using Caps.Expert.Application.Abstractions;
using Caps.Expert.Domain.Profiles;
using Microsoft.EntityFrameworkCore;

namespace Caps.Expert.Infrastructure.Persistence;

/// <summary>EF Core store for field requests.</summary>
public sealed class FieldChangeRequests(ExpertDbContext db) : IFieldChangeRequests
{
    public async Task<IReadOnlyList<FieldChangeRequest>> ListByProfileAsync(
        Guid profileId,
        CancellationToken ct
    ) =>
        await db
            .FieldChangeRequests.Include(x => x.ExpertProfile)
            .Where(x => x.ExpertProfileId == profileId)
            .OrderByDescending(x => x.CreatedAt)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<FieldChangeRequest>> ListPendingAsync(CancellationToken ct) =>
        await db
            .FieldChangeRequests.AsNoTracking()
            .Include(x => x.ExpertProfile)
            .Where(x => x.Status == FieldChangeStatus.PendingReview)
            .OrderBy(x => x.SubmittedAt)
            .ToListAsync(ct);

    public Task<FieldChangeRequest?> FindAsync(Guid id, CancellationToken ct) =>
        db
            .FieldChangeRequests.Include(x => x.ExpertProfile)
            .SingleOrDefaultAsync(x => x.Id == id, ct);

    public Task<Guid?> FindExpertUserIdAsync(Guid id, CancellationToken ct) =>
        db
            .FieldChangeRequests.Where(x => x.Id == id)
            .Select(x => (Guid?)x.ExpertProfile.UserId)
            .SingleOrDefaultAsync(ct);

    public void Add(FieldChangeRequest request) => db.FieldChangeRequests.Add(request);
}
