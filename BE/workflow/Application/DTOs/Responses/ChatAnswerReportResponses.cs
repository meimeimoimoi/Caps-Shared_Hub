using System.Text.Json;
using Caps.Workflow.Domain.Workspace;
using static Caps.Workflow.Application.AiChat.DTOs.ChatDtos;

namespace Caps.Workflow.Application.DTOs.Responses;

/// <summary>One chat message as it was when the report was made.</summary>
public sealed record ChatReportSnapshotMessage(
    Guid Id,
    string Sender,
    string Content,
    IReadOnlyList<CitationDto>? Citations,
    DateTimeOffset CreatedAt
);

/// <summary>A report row for the admin queue and for the reporting user.</summary>
public sealed record ChatAnswerReportSummary(
    Guid Id,
    Guid MessageId,
    Guid ConversationId,
    Guid ReporterUserId,
    string Reason,
    string? ReasonNote,
    int? CitationIndex,
    string? QuotedText,
    string Status,
    DateTimeOffset CreatedAt,
    DateTimeOffset? ResolvedAt
)
{
    public static ChatAnswerReportSummary From(ChatAnswerReport x) =>
        new(
            x.Id,
            x.MessageId,
            x.ConversationId,
            x.ReporterUserId,
            x.Reason,
            x.ReasonNote,
            x.CitationIndex,
            x.QuotedText,
            x.Status,
            x.CreatedAt,
            x.ResolvedAt
        );
}

/// <summary>A report with the conversation snapshot and the admin's decision.</summary>
public sealed record ChatAnswerReportDetail(
    ChatAnswerReportSummary Report,
    string? SuggestedSource,
    Guid? ResolvedBy,
    string? AdminReply,
    IReadOnlyList<ChatReportSnapshotMessage> Snapshot
)
{
    public static ChatAnswerReportDetail From(ChatAnswerReport x) =>
        new(
            ChatAnswerReportSummary.From(x),
            x.SuggestedSource,
            x.ResolvedBy,
            x.AdminReply,
            JsonSerializer.Deserialize<List<ChatReportSnapshotMessage>>(x.Snapshot) ?? []
        );
}
