using Caps.Common.Domain;

namespace Caps.Workflow.Domain.Review;

/// <summary>
/// A party asks a system admin to look again at a case the system ended by a deadline (2026-12-21): a person, never
/// the clock, has the last word on the money. At most one per case; the decision is final on the platform.
/// </summary>
public sealed class OutcomeReview
{
    public const string Open = "OPEN";

    /// <summary>The admin kept the split the system applied.</summary>
    public const string Kept = "KEPT";

    /// <summary>The admin applied another row of the split table.</summary>
    public const string Changed = "CHANGED";

    /// <summary>Working days the admin has to decide, as for a dispute; a target, never an automatic decision.</summary>
    public const int WorkingDaysToDecide = 2;

    private OutcomeReview() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid ReviewCaseId { get; private set; }
    public Guid RequestedBy { get; private set; }
    public string Reason { get; private set; } = default!;
    public string Status { get; private set; } = Open;
    public DateTimeOffset RequestedAt { get; private set; }
    public DateTimeOffset DecideBy { get; private set; }
    public Guid? DecidedBy { get; private set; }
    public DateTimeOffset? DecidedAt { get; private set; }
    public string? DecisionNote { get; private set; }

    // Only ReviewCase opens and decides reviews, so its split always matches
    internal static OutcomeReview Create(
        Guid reviewCaseId,
        Guid requestedBy,
        string reason,
        DateTimeOffset now,
        WorkCalendar calendar
    ) =>
        new()
        {
            ReviewCaseId = reviewCaseId,
            RequestedBy = requestedBy,
            Reason = reason,
            RequestedAt = now,
            DecideBy = calendar.AddWorkingDays(now, WorkingDaysToDecide),
        };

    internal void Decide(Guid adminUserId, bool changed, string note, DateTimeOffset now)
    {
        if (Status != Open)
        {
            throw WorkflowErrors.OutcomeReviewClosed();
        }
        Status = changed ? Changed : Kept;
        DecidedBy = adminUserId;
        DecidedAt = now;
        DecisionNote = note;
    }
}
