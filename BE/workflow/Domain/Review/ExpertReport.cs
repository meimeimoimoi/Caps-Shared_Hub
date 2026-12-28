using Caps.Common.Domain;

namespace Caps.Workflow.Domain.Review;

/// <summary>
/// A report that the expert of a case may be committing fraud or abuse: at most one from the client and one
/// from the system (empty reporter) per case. Staff review it outside the case (hold the payout, lock the
/// account); it never changes the case itself.
/// </summary>
public sealed class ExpertReport
{
    public const int MinReasonLength = 20;
    public const int MaxReasonLength = 2000;

    private ExpertReport() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid ReviewCaseId { get; private set; }
    public Guid ExpertUserId { get; private set; }
    public Guid ReporterUserId { get; private set; }
    public string Reason { get; private set; } = default!;
    public DateTimeOffset CreatedAt { get; private set; }

    public const int MinOutcomeLength = 10;

    /// <summary>Who closed the report, when, and what staff did; null while it is open.</summary>
    public Guid? ClosedBy { get; private set; }
    public DateTimeOffset? ClosedAt { get; private set; }
    public string? Outcome { get; private set; }

    public bool IsOpen => ClosedAt == null;

    /// <summary>Staff close the report with what they did (held the payout, locked the account, found nothing).</summary>
    public void Close(Guid staffId, string? outcome, DateTimeOffset now)
    {
        if (!IsOpen)
        {
            throw WorkflowErrors.ExpertReportClosed();
        }
        var text = outcome?.Trim();
        if (text is not { Length: >= MinOutcomeLength and <= MaxReasonLength })
        {
            throw WorkflowErrors.ReportReasonInvalid(MinOutcomeLength, MaxReasonLength);
        }
        ClosedBy = staffId;
        ClosedAt = now;
        Outcome = text;
    }

    internal static ExpertReport Create(
        Guid reviewCaseId,
        Guid expertUserId,
        Guid reporterUserId,
        string? reason,
        DateTimeOffset now
    )
    {
        var text = reason?.Trim();
        if (text is not { Length: >= MinReasonLength and <= MaxReasonLength })
        {
            throw WorkflowErrors.ReportReasonInvalid(MinReasonLength, MaxReasonLength);
        }
        return new ExpertReport
        {
            ReviewCaseId = reviewCaseId,
            ExpertUserId = expertUserId,
            ReporterUserId = reporterUserId,
            Reason = text,
            CreatedAt = now,
        };
    }
}
