using Caps.Common.Domain;

namespace Caps.Workflow.Domain.Workspace;

/// <summary>Payment source constants for AI usage records.</summary>
public static class AiUsagePaidWith
{
    public const string Free = "FREE";
    public const string Quota = "QUOTA";
    public const string Credit = "CREDIT";
}

/// <summary>Settlement state constants for AI usage records.</summary>
public static class AiUsageState
{
    public const string Reserved = "RESERVED";
    public const string Captured = "CAPTURED";
    public const string Refunded = "REFUNDED";
}

/// <summary>One AI operation and its settlement record, including historical quota and credit usage.</summary>
public sealed class AiUsage
{
    public Guid Id { get; set; } = UuidV7.NewGuid();
    public Guid UserId { get; set; }
    public Guid? ConversationId { get; set; }
    public Conversation? Conversation { get; set; }
    public Guid? QuestionId { get; set; }
    public ChatMessage? Question { get; set; }
    public string PaidWith { get; set; } = default!;
    public long CreditHold { get; set; }
    public string State { get; set; } = "RESERVED";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;

    private AiUsage() { }

    public static AiUsage Create(
        Guid userId,
        Guid? conversationId,
        Guid? questionId,
        string paidWith,
        long creditHold,
        string state,
        DateTimeOffset now,
        Guid? id = null
    )
    {
        return new AiUsage
        {
            Id = id ?? UuidV7.NewGuid(),
            UserId = userId,
            ConversationId = conversationId,
            QuestionId = questionId,
            PaidWith = paidWith,
            CreditHold = creditHold,
            State = state,
            CreatedAt = now,
            UpdatedAt = now,
        };
    }

    /// <summary>Keeps the billing record when its chat is deleted, dropping only the links to it.</summary>
    public void DetachFromConversation(DateTimeOffset now)
    {
        ConversationId = null;
        QuestionId = null;
        UpdatedAt = now;
    }

    public void TransitionState(string newState, DateTimeOffset now)
    {
        State = newState;
        UpdatedAt = now;
    }
}
