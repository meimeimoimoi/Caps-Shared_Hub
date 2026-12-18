using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>Repository for managing per-user default business tax profiles.</summary>
public interface IUserTaxProfileRepository
{
    Task<UserTaxProfile?> GetByUserIdAsync(Guid userId, CancellationToken ct = default);
    Task AddAsync(UserTaxProfile profile, CancellationToken ct = default);
    Task UpdateAsync(UserTaxProfile profile, CancellationToken ct = default);
}
