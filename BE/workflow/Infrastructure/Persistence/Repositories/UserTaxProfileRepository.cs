using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain.Workspace;
using Microsoft.EntityFrameworkCore;

namespace Caps.Workflow.Infrastructure.Persistence.Repositories;

/// <summary>EF Core store for per-user default business tax profiles.</summary>
public sealed class UserTaxProfileRepository(WorkflowDbContext dbContext)
    : IUserTaxProfileRepository
{
    private readonly DbSet<UserTaxProfile> _profiles = dbContext.Set<UserTaxProfile>();

    public async Task<UserTaxProfile?> GetByUserIdAsync(Guid userId, CancellationToken ct = default)
    {
        return await _profiles.FirstOrDefaultAsync(p => p.UserId == userId, ct);
    }

    public async Task AddAsync(UserTaxProfile profile, CancellationToken ct = default)
    {
        await _profiles.AddAsync(profile, ct);
    }
}
