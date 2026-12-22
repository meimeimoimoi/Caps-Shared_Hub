using Caps.Common.Domain;

namespace Caps.Workflow.Domain.Review;

// A person's last word on a case the system ended by itself, and on the running case of a locked expert
public sealed partial class ReviewCase
{
    // Steps in the case history and its events; the case's own status does not change
    public const string OutcomeStepPrefix = "OUTCOME_";
    public const string OutcomeReviewRequested = "OUTCOME_REVIEW_REQUESTED";
    public const string OutcomeReviewDecided = "OUTCOME_REVIEW_DECIDED";

    /// <summary>
    /// Calendar days the client has to ask. Must not outlast PayoutTransaction.HoldDays in billing: by then the
    /// expert may be paid, and money sent is never taken back (an architecture test compares the two).
    /// </summary>
    public const int ClientReviewDays = 7;

    /// <summary>Working days the expert has to ask; the client's refund waits that long.</summary>
    public const int ExpertReviewWorkingDays = 1;

    /// <summary>The rows of the split table an admin may apply instead.</summary>
    public const string OnTimeSplit = "ON_TIME";
    public const string LateSplit = "LATE";
    public const string UpheldSplit = "UPHELD";
    public const string NoDeliverySplit = "NO_DELIVERY";
    public static readonly string[] SplitRows =
    [
        OnTimeSplit,
        LateSplit,
        UpheldSplit,
        NoDeliverySplit,
    ];

    /// <summary>The row an admin applied after a review; null while the system's own split stands.</summary>
    public string? ReviewedSplit { get; private set; }

    /// <summary>A row of the table with this case's fee and the percentages frozen at booking.</summary>
    public ReviewSettlement SplitOf(string row) =>
        row switch
        {
            OnTimeSplit => DeliveredSplit(0),
            LateSplit => DeliveredSplit(LatePenaltyPct),
            UpheldSplit => WithoutExpert(DisputeUpheldRefundPct),
            NoDeliverySplit => WithoutExpert(NoDeliveryRefundPct),
            _ => throw WorkflowErrors.OutcomeSplitInvalid(),
        };

    private ReviewSettlement WithoutExpert(short refundPct) =>
        new(ShareOf(refundPct), Fee - ShareOf(refundPct), 0);

    /// <summary>
    /// Until when this party may ask, or null when they may not: the client after losing by silence (no answer, or no
    /// acceptance), the expert after a case that ended without a delivery. Every other ending came from a party's own
    /// step or an admin's decision. A closed case never moves again, so UpdatedAt is when it ended.
    /// </summary>
    public DateTimeOffset? OutcomeReviewUntil(Guid userId, WorkCalendar? calendar = null) =>
        Status switch
        {
            ReviewCaseStatus.AutoConfirmed
            or ReviewCaseStatus.Terminated when userId == RequesterUserId => UpdatedAt.AddDays(
                ClientReviewDays
            ),
            ReviewCaseStatus.DeliveryOverdue when userId == ExpertUserId => RefundFrom(calendar),
            _ => null,
        };

    /// <summary>When the client's refund may first be sent; null when the expert has nothing to contest.</summary>
    public DateTimeOffset? RefundFrom(WorkCalendar? calendar = null) =>
        Status == ReviewCaseStatus.DeliveryOverdue
            ? (calendar ?? WorkCalendar.WeekendsOnly).AddWorkingDays(
                UpdatedAt,
                ExpertReviewWorkingDays
            )
            : null;

    /// <summary>A party asks for the review; the caller stops the case's unsent money.</summary>
    public (OutcomeReview Review, ReviewStatusHistory History) RequestOutcomeReview(
        Guid userId,
        string? reason,
        OutcomeReview? existing,
        DateTimeOffset now,
        WorkCalendar? calendar = null
    )
    {
        EnsureVisibleTo(userId);
        var until =
            OutcomeReviewUntil(userId, calendar) ?? throw WorkflowErrors.CaseStatusInvalid(Status);
        if (existing is not null)
        {
            throw WorkflowErrors.OutcomeReviewExists();
        }
        if (now >= until)
        {
            throw WorkflowErrors.DeadlinePassed();
        }
        var review = OutcomeReview.Create(
            Id,
            userId,
            RequiredText(reason, "Reason"),
            now,
            calendar ?? WorkCalendar.WeekendsOnly
        );
        return (review, OutcomeStep(OutcomeReviewRequested, userId, null, now));
    }

    /// <summary>
    /// The admin's final decision: keep the split (row null) or apply another row, always with a reason; the caller
    /// gives billing the split of Settle().
    /// </summary>
    public ReviewStatusHistory DecideOutcomeReview(
        OutcomeReview review,
        Guid adminUserId,
        string? row,
        string? note,
        DateTimeOffset now
    )
    {
        EnsureNeutral(adminUserId);
        var text = RequiredText(note, "Decision note", fromStaff: true);
        // The same money under another name would be told to the parties as a change
        if (row is not null && SplitOf(row) == Settle())
        {
            throw WorkflowErrors.OutcomeSplitInvalid();
        }
        review.Decide(adminUserId, row is not null, text, now);
        ReviewedSplit = row;
        return OutcomeStep(OutcomeReviewDecided, adminUserId, text, now);
    }

    private ReviewStatusHistory OutcomeStep(
        string step,
        Guid actorUserId,
        string? note,
        DateTimeOffset now
    ) => ReviewStatusHistory.Record(Id, Status, step, actorUserId, note, now);

    /// <summary>Why a case ended: an admin locked the expert's account and closed it (2026-12-21).</summary>
    public const string ExpertLocked = "EXPERT_LOCKED";

    /// <summary>Waiting for the expert, with nothing delivered: a locked expert can never finish these.</summary>
    public static readonly string[] StuckWhenExpertLocked =
    [
        ReviewCaseStatus.PendingExpertResponse,
        ReviewCaseStatus.InReview,
        ReviewCaseStatus.AwaitingUserInformation,
    ];

    /// <summary>
    /// Tells staff that this case is stuck because they locked its expert. The reporter is the admin who locked the
    /// account, which is what sets it apart from the client's and the system's reports.
    /// </summary>
    public ExpertReport ReportLockedExpert(Guid adminUserId, DateTimeOffset now) =>
        ExpertReport.Create(
            Id,
            ExpertUserId,
            adminUserId,
            "Hệ thống: tài khoản chuyên gia bị khóa khi hồ sơ này đang chờ chuyên gia. Hãy đóng hồ sơ và hoàn 100% cho khách, hoặc mở khóa để chuyên gia làm tiếp.",
            now
        );

    /// <summary>True when this open report lets an admin close the case and refund the client in full.</summary>
    public bool RefundableBy(ExpertReport report) =>
        report.IsOpen
        && report.ReporterUserId != Guid.Empty
        && report.ReporterUserId != RequesterUserId
        && StuckWhenExpertLocked.Contains(Status);

    /// <summary>
    /// The admin ends the stuck case of a locked expert: declined without violation points, and the caller refunds
    /// the client in full and frees the slot.
    /// </summary>
    public ReviewStatusHistory CloseForLockedExpert(
        ExpertReport report,
        Guid adminUserId,
        DateTimeOffset now
    )
    {
        EnsureNeutral(adminUserId);
        if (!RefundableBy(report))
        {
            throw WorkflowErrors.CaseStatusInvalid(Status);
        }
        DeclineReason = ExpertLocked;
        return MoveTo(ReviewCaseStatus.ExpertDeclined, adminUserId, ExpertLocked, now);
    }
}
