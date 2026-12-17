using Caps.Workflow.Infrastructure.Persistence.Repositories;
using Caps.Workflow.Infrastructure.Security;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>Converts existing tax profiles without copying the plaintext into another durable store.</summary>
public static class TaxProfileBackfill
{
    /// <summary>Processes bounded batches and validates the protection constraint when complete.</summary>
    public static async Task<int> RunAsync(IServiceProvider services, CancellationToken ct)
    {
        await using var scope = services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<WorkflowDbContext>();
        var protection = scope.ServiceProvider.GetRequiredService<TaxProfileProtection>();
        var converted = 0;

        while (true)
        {
            var batch = await db
                .UserTaxProfiles.AsNoTracking()
                .Where(row => row.EncryptedProfile == null)
                .OrderBy(row => row.UserId)
                .Take(100)
                .ToListAsync(ct);
            if (batch.Count == 0)
            {
                break;
            }

            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            foreach (var row in batch)
            {
                var envelope = protection.Protect(UserTaxProfileRepository.ReadLegacy(row));
                converted += await db
                    .UserTaxProfiles.Where(current =>
                        current.UserId == row.UserId
                        && current.Version == row.Version
                        && current.EncryptedProfile == null
                    )
                    .ExecuteUpdateAsync(
                        setters =>
                            setters
                                .SetProperty(current => current.EncryptedProfile, envelope)
                                .SetProperty(current => current.DefaultPeriodStart, (DateOnly?)null)
                                .SetProperty(current => current.DefaultPeriodEnd, (DateOnly?)null)
                                .SetProperty(current => current.RevenueTier, (string?)null)
                                .SetProperty(current => current.BusinessSector, (string?)null),
                        ct
                    );
            }

            await transaction.CommitAsync(ct);
        }

        await db.Database.ExecuteSqlRawAsync(
            "ALTER TABLE workspace.user_tax_profiles VALIDATE CONSTRAINT ck_user_tax_profiles_protected",
            ct
        );
        return converted;
    }
}
