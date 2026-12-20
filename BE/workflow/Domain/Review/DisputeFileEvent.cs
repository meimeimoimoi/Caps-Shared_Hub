namespace Caps.Workflow.Domain.Review;

/// <summary>Append-only access decision for a dispute, without document content or storage keys.</summary>
public sealed record DisputeFileEvent(
    Guid Id,
    Guid DisputeId,
    Guid? FileId,
    Guid ActorId,
    Guid? RequestId,
    string Action,
    string? ReasonCode,
    DateTimeOffset At
);
