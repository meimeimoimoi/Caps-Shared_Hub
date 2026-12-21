using Caps.Common.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Caps.Expert.Infrastructure.Persistence;

/// <summary>Processes only the service-owned data of the paired synthetic account.</summary>
public sealed class ExpertClosureStep(ExpertDbContext db) : IFixtureClosureStep
{
    public string Service => "Expert";

    public async Task<FixtureReceipt> ProcessAsync(Guid subject, CancellationToken ct)
    {
        if (await db.ExpertProfiles.AnyAsync(p => p.UserId == subject, ct))
            return new("Review", "ExpertEvidenceAndObligations");
        return new("Confirmed", "NoExpertProfile");
    }
}
