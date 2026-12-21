using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain.Exceptions;

namespace Caps.Workflow.Application.Features.AiChat;

/// <summary>Use case for removing an AI chat conversation from the user's history.</summary>
public static class DeleteConversation
{
    /// <summary>Command to delete one conversation owned by the user.</summary>
    public sealed record DeleteConversationCommand(Guid ConversationId, Guid UserId);

    /// <summary>
    /// Hard-deletes the conversation; its messages go with it through the database cascade.
    /// AI usage records stay for billing history and only lose their links to the chat.
    /// </summary>
    public sealed class DeleteConversationHandler(
        IConversationRepository conversationRepository,
        IAiUsageRepository aiUsageRepository,
        IUnitOfWork unitOfWork,
        TimeProvider timeProvider,
        ITemporaryChatStore? temporary = null
    ) : ICommandHandler<DeleteConversationCommand>
    {
        public async Task HandleAsync(DeleteConversationCommand command, CancellationToken ct)
        {
            var conversation = await conversationRepository.GetByIdAsync(
                command.ConversationId,
                ct
            );

            // Another user's conversation answers as missing, so ids cannot be probed.
            if (conversation is null || conversation.UserId != command.UserId)
            {
                throw WorkflowErrors.ConversationNotFound(command.ConversationId);
            }

            var now = timeProvider.GetUtcNow();
            var usages = await aiUsageRepository.FindByConversationsAsync([conversation.Id], ct);
            foreach (var usage in usages)
            {
                usage.DetachFromConversation(now);
            }

            conversationRepository.Remove(conversation);
            await unitOfWork.SaveChangesAsync(ct);
            temporary?.Clear(command.UserId, command.ConversationId, null);
        }
    }
}
