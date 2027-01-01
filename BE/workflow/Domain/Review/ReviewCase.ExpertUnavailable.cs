namespace Caps.Workflow.Domain.Review;

// Cases whose expert can no longer work on them: a locked account or a field taken back
public sealed partial class ReviewCase
{
    /// <summary>Why a case ended: its expert's account was locked (2026-12-21).</summary>
    public const string ExpertLocked = "EXPERT_LOCKED";

    /// <summary>
    /// Open cases a locked expert can no longer serve, delivered or not (2026-12-29). The lock already has its reason,
    /// so each one closes with a full refund when the lock takes effect; the expert had the notice days to finish.
    /// </summary>
    public static readonly string[] ClosedWhenExpertLocked =
    [
        ReviewCaseStatus.PendingExpertResponse,
        ReviewCaseStatus.InReview,
        ReviewCaseStatus.AwaitingUserInformation,
        ReviewCaseStatus.AwaitingAcceptance,
        ReviewCaseStatus.AwaitingFix,
        ReviewCaseStatus.Disputed,
    ];

    /// <summary>
    /// Ends an open case whose expert was locked: declined without violation points (the lock is the sanction), an
    /// open dispute closed with a full refund, and the caller refunds the client in full and frees the slot. The
    /// result is never shown afterwards, as the client got their money back for it.
    /// </summary>
    public ReviewStatusHistory CloseForLockedExpert(
        Guid adminUserId,
        ReviewDispute? openDispute,
        DateTimeOffset now
    )
    {
        if (!ClosedWhenExpertLocked.Contains(Status))
        {
            throw WorkflowErrors.CaseStatusInvalid(Status);
        }
        if (Status == ReviewCaseStatus.Disputed)
        {
            var dispute = openDispute ?? throw WorkflowErrors.DisputeNotFound();
            EnsureDispute(dispute);
            dispute.Resolve(adminUserId, 100, ExpertLocked, now);
        }
        DeclineReason = ExpertLocked;
        return MoveTo(ReviewCaseStatus.ExpertDeclined, adminUserId, ExpertLocked, now);
    }

    /// <summary>
    /// The expert can no longer take this unpaid booking (field taken back, account locked): it ends like an unpaid
    /// booking that expired, and money that lands later is refunded on arrival.
    /// </summary>
    public ReviewStatusHistory CancelUnpaid(string reason, DateTimeOffset now)
    {
        EnsureStatus(ReviewCaseStatus.AwaitingPayment);
        return MoveTo(ReviewCaseStatus.CancelledUnpaid, null, reason, now);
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
