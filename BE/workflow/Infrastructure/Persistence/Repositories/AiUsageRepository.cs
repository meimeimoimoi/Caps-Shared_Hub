using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain.Workspace;
using Microsoft.EntityFrameworkCore;

namespace Caps.Workflow.Infrastructure.Persistence.Repositories;

/// <summary>EF Core store for AI chat usage records.</summary>
public sealed class AiUsageRepository(WorkflowDbContext dbContext) : IAiUsageRepository
{
    private readonly DbSet<AiUsage> _aiUsages = dbContext.Set<AiUsage>();

    public async Task AddAsync(AiUsage usage, CancellationToken ct = default)
    {
        await _aiUsages.AddAsync(usage, ct);
    }

    public async Task<IReadOnlyList<AiUsage>> FindByConversationsAsync(
        IReadOnlyCollection<Guid> conversationIds,
        CancellationToken ct = default
    )
    {
        if (conversationIds.Count == 0)
        {
            return [];
        }

        // Also matches records that only point at one of the conversations' messages.
        return await _aiUsages
            .Where(u =>
                (u.ConversationId.HasValue && conversationIds.Contains(u.ConversationId.Value))
                || (
                    u.QuestionId.HasValue
                    && dbContext.ChatMessages.Any(m =>
                        m.Id == u.QuestionId.Value && conversationIds.Contains(m.ConversationId)
                    )
                )
            )
            .ToListAsync(ct);
    }

    public async Task<IReadOnlyList<AiUsage>> FindByQuestionIdsAsync(
        IReadOnlyCollection<Guid> questionIds,
        CancellationToken ct = default
    )
    {
        if (questionIds.Count == 0)
        {
            return [];
        }

        return await _aiUsages
            .Where(u => u.QuestionId.HasValue && questionIds.Contains(u.QuestionId.Value))
            .ToListAsync(ct);
    }
}
