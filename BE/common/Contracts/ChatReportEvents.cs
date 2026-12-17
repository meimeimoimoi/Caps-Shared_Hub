namespace Caps.Contracts;

/// <summary>
/// An admin resolved a user's report about an AI chat answer (CONFIRMED or NOT_AN_ERROR).
/// Published by the workflow service via the outbox; the notification service keeps an
/// in-app notification and pushes it via SignalR (no email).
/// </summary>
public sealed record ChatAnswerReportResolvedEvent(
    Guid Id,
    Guid ReportId,
    Guid ConversationId,
    Guid MessageId,
    Guid ReporterUserId,
    string Status,
    string? AdminReply,
    DateTimeOffset OccurredAt
);
