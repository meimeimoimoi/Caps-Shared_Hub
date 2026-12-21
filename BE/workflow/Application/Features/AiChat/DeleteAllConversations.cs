using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;

namespace Caps.Workflow.Application.Features.AiChat;

/// <summary>Use case for clearing the user's whole AI chat history.</summary>
public static class DeleteAllConversations
{
    /// <summary>Command to delete every conversation owned by the user.</summary>
    public sealed record DeleteAllConversationsCommand(Guid UserId);

    /// <summary>
    /// Hard-deletes all of the user's conversations in one save; messages follow through the
    /// database cascade and AI usage records stay for billing, only losing their chat links.
    /// Returns how many conversations were deleted.
    /// </summary>
    public sealed class DeleteAllConversationsHandler(
        IConversationRepository conversationRepository,
        IAiUsageRepository aiUsageRepository,
        IUnitOfWork unitOfWork,
        TimeProvider timeProvider,
        ITemporaryChatStore? temporary = null
    ) : ICommandHandler<DeleteAllConversationsCommand, int>
    {
        public async Task<int> HandleAsync(
            DeleteAllConversationsCommand command,
            CancellationToken ct
        )
        {
            var conversations = await conversationRepository.FindAllByUserForUpdateAsync(
                command.UserId,
                ct
            );
            if (conversations.Count == 0)
            {
                return 0;
            }

            var now = timeProvider.GetUtcNow();
            var ids = conversations.Select(c => c.Id).ToList();
            var usages = await aiUsageRepository.FindByConversationsAsync(ids, ct);
            foreach (var usage in usages)
            {
                usage.DetachFromConversation(now);
            }

            foreach (var conversation in conversations)
            {
                conversationRepository.Remove(conversation);
            }

            await unitOfWork.SaveChangesAsync(ct);
            temporary?.Clear(command.UserId, null, null);
            return conversations.Count;
        }
    }
}
