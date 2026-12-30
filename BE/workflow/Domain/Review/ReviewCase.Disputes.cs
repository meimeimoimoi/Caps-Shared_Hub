using Caps.Common.Domain;

namespace Caps.Workflow.Domain.Review;

// The client's complaint about a delivery and the admin's decision
public sealed partial class ReviewCase
{
    /// <summary>
    /// The client complains about the delivery before accepting it; auto-confirm stops until an admin decides.
    /// Once per case: a disputed case never returns to awaiting acceptance. The expert first gets one chance to
    /// fix the result, except for a serious breach (fraud, confidentiality), which goes straight to the admin.
    /// </summary>
    public (ReviewDispute Dispute, ReviewStatusHistory History) OpenDispute(
        Guid requesterUserId,
        string? reason,
        string? description,
        DateTimeOffset now,
        WorkCalendar? calendar = null
    )
    {
        EnsureRequester(requesterUserId);
        EnsureStep(ReviewCaseStatus.AwaitingAcceptance, AcceptanceDeadline, now);
        if (reason is null || !ReviewDispute.Reasons.Contains(reason))
        {
            throw WorkflowErrors.DisputeReasonInvalid();
        }
        if (FixAvailable && reason != ReviewDispute.SeriousBreach)
        {
            throw WorkflowErrors.FixFirst();
        }
        var dispute = ReviewDispute.Create(
            Id,
            reason,
            RequiredText(description, "Description"),
            now,
            calendar ?? WorkCalendar.WeekendsOnly
        );
        return (dispute, MoveTo(ReviewCaseStatus.Disputed, requesterUserId, reason, now));
    }

    /// <summary>The expert's one explanation, for the admin to read before deciding.</summary>
    public void AddExpertStatement(
        ReviewDispute dispute,
        Guid expertProfileId,
        string? statement,
        DateTimeOffset now
    )
    {
        EnsureExpert(expertProfileId);
        EnsureDispute(dispute);
        dispute.AddStatement(RequiredText(statement, "Statement"), now);
    }

    /// <summary>
    /// The admin's decision: rejected (0) or upheld (DisputeUpheldRefundPct back to the client, the rest split
    /// as Settle says); the caller settles the escrow.
    /// The admin waits for the expert's statement, or for its window to end.
    /// </summary>
    public ReviewStatusHistory ResolveDispute(
        ReviewDispute dispute,
        Guid adminUserId,
        short refundPct,
        string? note,
        DateTimeOffset now
    )
    {
        EnsureDispute(dispute);
        EnsureNeutral(adminUserId);
        if (refundPct is not (0 or DisputeUpheldRefundPct))
        {
            throw WorkflowErrors.DisputeRefundInvalid();
        }
        // An upheld serious breach (fraud, leaked information) voids the deal: the whole fee goes back (BLDS art.
        // 127, 131, 423, 427; Trí 2026-12-29), so the expert and the platform keep nothing
        if (refundPct > 0 && dispute.Reason == ReviewDispute.SeriousBreach)
        {
            refundPct = 100;
        }
        var reason = RequiredText(note, "Decision note", fromStaff: true);
        dispute.EnsureDecidable(now);
        dispute.Resolve(adminUserId, refundPct, reason, now);
        DisputeRefundPct = refundPct;
        CompletedAt = now;
        return MoveTo(ReviewCaseStatus.Resolved, adminUserId, reason, now);
    }

    /// <summary>The client drops the complaint, which accepts the delivery; the caller settles as for a confirm.</summary>
    public ReviewStatusHistory WithdrawDispute(
        ReviewDispute dispute,
        Guid requesterUserId,
        DateTimeOffset now
    )
    {
        EnsureRequester(requesterUserId);
        EnsureDispute(dispute);
        dispute.Withdraw(now);
        CompletedAt = now;
        return MoveTo(ReviewCaseStatus.Completed, requesterUserId, null, now);
    }

    /// <summary>An admin whose own account is the client or the expert of the case leaves it to another admin.</summary>
    public void EnsureNeutral(Guid adminUserId)
    {
        if (adminUserId == RequesterUserId || adminUserId == ExpertUserId)
        {
            throw WorkflowErrors.AdminIsParty();
        }
    }

    private void EnsureDispute(ReviewDispute dispute)
    {
        EnsureStatus(ReviewCaseStatus.Disputed);
        if (dispute.ReviewCaseId != Id)
        {
            throw WorkflowErrors.ReviewCaseNotFound();
        }
    }

    /// <summary>The client reports the expert of this case for suspected fraud or abuse; staff review it.</summary>
    public ExpertReport ReportExpert(Guid requesterUserId, string? reason, DateTimeOffset now)
    {
        EnsureRequester(requesterUserId);
        // An unpaid booking costs nothing and the expert never saw it: no ground to accuse them
        if (UnpaidStatuses.Contains(Status))
        {
            throw WorkflowErrors.CaseStatusInvalid(Status);
        }
        return ExpertReport.Create(Id, ExpertUserId, requesterUserId, reason, now);
    }
}
