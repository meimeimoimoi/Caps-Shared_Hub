using Caps.Expert.Application.Abstractions;
using Microsoft.EntityFrameworkCore;

namespace Caps.Expert.Infrastructure.Persistence;

public sealed class SignedRegister(ExpertDbContext db) : ISignedRegister
{
    public Task<SignedRow[]> ListAsync(int page, CancellationToken ct) =>
        db.Set<Caps.Expert.Domain.Profiles.ExpertAgreement>()
            .AsNoTracking()
            .Where(x => x.SignedAt != null)
            .OrderByDescending(x => x.SignedAt)
            .ThenBy(x => x.ProfileId)
            .Select(x => new SignedRow(
                x.ProfileId,
                x.Version,
                null,
                x.SignedAt!.Value,
                x.Method ?? "OTP"
            ))
            .Skip((page - 1) * 30)
            .Take(30)
            .ToArrayAsync(ct);
}
