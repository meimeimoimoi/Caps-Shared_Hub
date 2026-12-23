namespace Caps.Workflow.Domain.Review;

// Cases whose expert can no longer work on them: a locked account or a field taken back
public sealed partial class ReviewCase
{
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

    /// <summary>
    /// A step in the history (the status stays) and a decline reason: an admin took back the field this case's document
    /// type needs (2026-12-22). A waiting request is closed with it; on a running one the client may stop.
    /// </summary>
    public const string FieldRevoked = "EXPERT_FIELD_REVOKED";

    /// <summary>Accepted and not delivered yet: the client may go on or stop with a full refund.</summary>
    public static readonly string[] StoppableWhenFieldRevoked =
    [
        ReviewCaseStatus.InReview,
        ReviewCaseStatus.AwaitingUserInformation,
    ];

    /// <summary>Tells the client of a running case; null when the case is past that point.</summary>
    public ReviewStatusHistory? RecordFieldRevoked(DateTimeOffset now) =>
        StoppableWhenFieldRevoked.Contains(Status)
            ? ReviewStatusHistory.Record(Id, Status, FieldRevoked, null, null, now)
            : null;

    /// <summary>
    /// The client stops a running case whose expert lost the needed field: declined without violation points, and the
    /// caller refunds the client in full and frees the slot. The caller checks the step was recorded.
    /// </summary>
    public ReviewStatusHistory StopForRevokedField(Guid requesterUserId, DateTimeOffset now)
    {
        EnsureRequester(requesterUserId);
        if (!StoppableWhenFieldRevoked.Contains(Status))
        {
            throw WorkflowErrors.CaseStatusInvalid(Status);
        }
        DeclineReason = FieldRevoked;
        return MoveTo(ReviewCaseStatus.ExpertDeclined, requesterUserId, FieldRevoked, now);
    }
}
