using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>Receipts for ordinary AI turns. Temporary chats never use this port.</summary>
public interface IChatActivity
{
    /// <summary>Queues both events in the transaction that saves a completed turn.</summary>
    void Completed(Guid userId, ChatMessage question, ChatMessage answer, int attachments);

    /// <summary>Records only identifiers after the failed transaction has been disposed.</summary>
    Task FailedAsync(Guid userId, ChatMessage question, int attachments, bool cancelled);

    Task DraftPreparedAsync(Guid userId, Guid conversationId, Guid messageId, CancellationToken ct);
}
