using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Security;
using Microsoft.EntityFrameworkCore;

namespace Caps.Workflow.Infrastructure.Persistence.Repositories;

/// <summary>EF Core store for per-user default business tax profiles.</summary>
internal sealed class UserTaxProfileRepository(
    WorkflowDbContext dbContext,
    TaxProfileProtection protection
) : IUserTaxProfileRepository
{
    public async Task<UserTaxProfile?> GetByUserIdAsync(Guid userId, CancellationToken ct = default)
    {
        var row = await dbContext.UserTaxProfiles.FindAsync([userId], ct);
        return row switch
        {
            null => null,
            { EncryptedProfile: { } encrypted } => protection.Unprotect(
                row.UserId,
                row.UpdatedAt,
                encrypted
            ),
            _ => ReadLegacy(row),
        };
    }

    public async Task AddAsync(UserTaxProfile profile, CancellationToken ct = default)
    {
        await dbContext.UserTaxProfiles.AddAsync(
            new UserTaxProfileRow
            {
                UserId = profile.UserId,
                UpdatedAt = profile.UpdatedAt,
                EncryptedProfile = protection.Protect(profile),
            },
            ct
        );
    }

    public async Task UpdateAsync(UserTaxProfile profile, CancellationToken ct = default)
    {
        var row =
            await dbContext.UserTaxProfiles.FindAsync([profile.UserId], ct)
            ?? throw new DbUpdateConcurrencyException(
                "The tax profile was removed before the update."
            );
        row.EncryptedProfile = protection.Protect(profile);
        row.UpdatedAt = profile.UpdatedAt;
        row.DefaultPeriodStart = null;
        row.DefaultPeriodEnd = null;
        row.RevenueTier = null;
        row.BusinessSector = null;
    }

    internal static UserTaxProfile ReadLegacy(UserTaxProfileRow row) =>
        UserTaxProfile.Create(
            row.UserId,
            row.DefaultPeriodStart,
            row.DefaultPeriodEnd,
            row.RevenueTier,
            row.BusinessSector,
            row.UpdatedAt
        );
}
