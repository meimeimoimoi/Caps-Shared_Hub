using Caps.Workflow.Domain.Workspace;
using static Caps.Workflow.Application.AiChat.DTOs.ChatDtos;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>A temporary conversation or the attachment context of a persistent conversation.</summary>
public sealed record ChatScope(Guid Owner, Guid Session, Guid Conversation, bool Temporary);

/// <summary>Bounded metadata for a scanned file retained within the caller's current session.</summary>
public sealed record ChatFileRef(Guid Id, string FileName, DateTimeOffset ExpiresAt, int SizeBytes);

/// <summary>State available only during a single serialized continuation.</summary>
public sealed record ChatContinuation(
    ChatScope Scope,
    Guid Operation,
    IReadOnlyList<ChatMessage> History,
    IReadOnlyList<ChatAttachmentInputDto> Files,
    IReadOnlyList<Guid> Selected
);

/// <summary>Provides volatile session storage without persisting temporary messages in Workflow.</summary>
public interface ITemporaryChatStore
{
    ChatScope Start(Guid owner, Guid session);
    ChatContinuation Begin(ChatScope scope, IReadOnlyList<Guid> selected);
    void Finish(
        ChatContinuation turn,
        SendChatMessageResultDto? result,
        IReadOnlyList<ChatAttachmentInputDto>? uploaded
    );
    ChatFileRef[] Files(ChatScope scope);
    void Forget(ChatScope scope, Guid? file);
    void Clear(Guid owner, Guid? chat, Guid? session);
}
