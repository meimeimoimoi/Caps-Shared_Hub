using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>Repository for managing AI chat conversations.</summary>
public interface IConversationRepository
{
    Task<Conversation?> GetByIdAsync(Guid id, CancellationToken ct = default);
    Task<IReadOnlyList<Conversation>> GetByUserIdAsync(Guid userId, CancellationToken ct = default);
    Task AddAsync(Conversation conversation, CancellationToken ct = default);
    Task<IReadOnlyList<Conversation>> FindAllByUserForUpdateAsync(
        Guid userId,
        CancellationToken ct = default
    );
    void Remove(Conversation conversation);
}
