using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>Users' reports about wrong AI chat answers; one per user per message.</summary>
public interface IChatAnswerReportRepository
{
    Task<bool> ExistsAsync(Guid messageId, Guid reporterUserId, CancellationToken ct);

    /// <summary>The report, tracked so resolving it is saved.</summary>
    Task<ChatAnswerReport?> FindAsync(Guid id, CancellationToken ct);

    /// <summary>Open reports newest first, or resolved ones most recently resolved first; untracked, at most 200.</summary>
    Task<IReadOnlyList<ChatAnswerReport>> ListAsync(
        bool open,
        string? reason,
        CancellationToken ct
    );

    void Add(ChatAnswerReport report);
}
