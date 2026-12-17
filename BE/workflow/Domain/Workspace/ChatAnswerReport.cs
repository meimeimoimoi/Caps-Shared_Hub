using Caps.Common.Domain;

namespace Caps.Workflow.Domain.Workspace;

/// <summary>Why a user thinks an AI answer is wrong; OTHER needs the user's own note.</summary>
public static class ChatAnswerReportReason
{
    public const string OutdatedLaw = "OUTDATED_LAW";
    public const string CitationMismatch = "CITATION_MISMATCH";
    public const string NoBasis = "NO_BASIS";
    public const string WrongFigure = "WRONG_FIGURE";
    public const string OffTopic = "OFF_TOPIC";
    public const string Contradiction = "CONTRADICTION";
    public const string Other = "OTHER";

    public static readonly IReadOnlySet<string> All = new HashSet<string>
    {
        OutdatedLaw,
        CitationMismatch,
        NoBasis,
        WrongFigure,
        OffTopic,
        Contradiction,
        Other,
    };
}

/// <summary>Where a report stands: open, or decided by a system admin.</summary>
public static class ChatAnswerReportStatus
{
    public const string Open = "OPEN";
    public const string Confirmed = "CONFIRMED";
    public const string NotAnError = "NOT_AN_ERROR";
}

/// <summary>
/// A user's report that an AI chat answer is wrong. It keeps a snapshot of the reported turn and the turns
/// before it, because the user may delete the conversation afterwards. One report per user per message.
/// </summary>
public sealed class ChatAnswerReport
{
    public const int MaxNoteLength = 1000;
    public const int MaxQuotedTextLength = 2000;
    public const int MaxSuggestedSourceLength = 500;
    public const int MaxReplyLength = 2000;

    private ChatAnswerReport() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid MessageId { get; private set; }
    public Guid ConversationId { get; private set; }
    public Guid ReporterUserId { get; private set; }
    public string Reason { get; private set; } = default!;
    public string? ReasonNote { get; private set; }

    /// <summary>Zero-based index into the reported answer's citations; null when the whole answer is reported.</summary>
    public int? CitationIndex { get; private set; }
    public string? QuotedText { get; private set; }
    public string? SuggestedSource { get; private set; }

    /// <summary>JSON array of the reported message and the turns before it, taken when the report is made.</summary>
    public string Snapshot { get; private set; } = default!;
    public DateTimeOffset CreatedAt { get; private set; }

    public string Status { get; private set; } = ChatAnswerReportStatus.Open;
    public Guid? ResolvedBy { get; private set; }
    public DateTimeOffset? ResolvedAt { get; private set; }

    /// <summary>Optional reply from the admin; they may decide without answering.</summary>
    public string? AdminReply { get; private set; }

    public bool IsOpen => Status == ChatAnswerReportStatus.Open;

    public static ChatAnswerReport Create(
        ChatMessage message,
        Guid reporterUserId,
        string? reason,
        string? reasonNote,
        int? citationIndex,
        int citationCount,
        string? quotedText,
        string? suggestedSource,
        string snapshot,
        DateTimeOffset now
    )
    {
        if (message.Sender != ChatMessageSender.AI)
        {
            throw Exceptions.WorkflowErrors.ChatReportNotAiAnswer();
        }
        if (reason is null || !ChatAnswerReportReason.All.Contains(reason))
        {
            throw Exceptions.WorkflowErrors.ChatReportReasonInvalid();
        }
        var note = Clean(reasonNote, MaxNoteLength);
        if (reason == ChatAnswerReportReason.Other && note is null)
        {
            throw Exceptions.WorkflowErrors.ChatReportNoteRequired();
        }
        if (citationIndex is { } index && (index < 0 || index >= citationCount))
        {
            throw Exceptions.WorkflowErrors.ChatReportCitationInvalid();
        }
        return new ChatAnswerReport
        {
            MessageId = message.Id,
            ConversationId = message.ConversationId,
            ReporterUserId = reporterUserId,
            Reason = reason,
            ReasonNote = note,
            CitationIndex = citationIndex,
            QuotedText = Clean(quotedText, MaxQuotedTextLength),
            SuggestedSource = Clean(suggestedSource, MaxSuggestedSourceLength),
            Snapshot = snapshot,
            CreatedAt = now,
        };
    }

    /// <summary>A system admin confirms the answer was wrong or finds no error, with an optional reply.</summary>
    public void Resolve(Guid adminId, string? status, string? reply, DateTimeOffset now)
    {
        if (!IsOpen)
        {
            throw Exceptions.WorkflowErrors.ChatReportAlreadyResolved();
        }
        if (status is not (ChatAnswerReportStatus.Confirmed or ChatAnswerReportStatus.NotAnError))
        {
            throw Exceptions.WorkflowErrors.ChatReportStatusInvalid();
        }
        Status = status;
        ResolvedBy = adminId;
        ResolvedAt = now;
        AdminReply = Clean(reply, MaxReplyLength);
    }

    private static string? Clean(string? text, int max)
    {
        var trimmed = text?.Trim();
        if (string.IsNullOrEmpty(trimmed))
        {
            return null;
        }
        if (trimmed.Length > max)
        {
            throw Exceptions.WorkflowErrors.ChatReportTextTooLong(max);
        }
        return trimmed;
    }
}
