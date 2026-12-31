using Caps.Common.Domain;

namespace Caps.Workflow.Domain.Review;

// How a case ends without a user action, and how its fee splits
public sealed partial class ReviewCase
{
    public const string NoResponseViolation = "NO_RESPONSE";
    public const string LateViolation = "LATE";
    public const string FixIgnoredViolation = "FIX_IGNORED";
    public const string WithdrewViolation = "WITHDREW";
    public const string NoDeliveryViolation = "NO_DELIVERY";
    public const string DisputeUpheldViolation = "DISPUTE_UPHELD";

    /// <summary>
    /// The violation a step records against the expert (2026-11-20), or null. Lateness is measured against the
    /// delivery deadline, so an extension the client agreed to moves it and the case is no longer late.
    /// </summary>
    public string? ViolationOf(ReviewStatusHistory change) =>
        change.ToStatus switch
        {
            // Let a paid request expire unanswered; declining it is free (2026-12-19)
            ReviewCaseStatus.ExpertTimeout => NoResponseViolation,
            ReviewCaseStatus.DeliveryOverdue => NoDeliveryViolation,
            ReviewCaseStatus.ExpertDeclined when change.Note == ExpertWithdrew => noticeTooLate
                ? NoDeliveryViolation
                : WithdrewViolation,
            // The fixed delivery is not a second late delivery
            ReviewCaseStatus.AwaitingAcceptance
                when change.FromStatus == ReviewCaseStatus.InReview
                    && DeliveredAt > DeliveryDeadline => LateViolation,
            // The fix round is part of the signed contract; the client withdrawing later does not undo it (2026-12-20)
            ReviewCaseStatus.Disputed when change.Note == ReviewDispute.FixNotDelivered =>
                FixIgnoredViolation,
            // An upheld dispute counts like Amazon's lost A-to-z claims; a rejected or withdrawn one does not
            ReviewCaseStatus.Resolved when DisputeRefundPct > 0 => DisputeUpheldViolation,
            _ => null,
        };

    /// <summary>
    /// The split of the held fee. A client who went silent gets the shares frozen at booking. An upheld dispute
    /// or no delivery at all refunds one share to the client, the platform keeps the rest and the expert gets
    /// nothing; from contract 1.4 the rest of an upheld dispute splits as booked instead. A late delivery (2026-11-20) refunds the client out of the platform's share and the expert keeps
    /// theirs; otherwise the platform fee splits as booked.
    /// </summary>
    public ReviewSettlement Settle()
    {
        if (TerminationReason == UserNonResponse)
        {
            var back = Fee * NoResponseRefundPct / 100;
            var paid = Fee * NoResponseExpertPct / 100;
            return new(back, Fee - back - paid, paid);
        }
        // No delivery: the client gets one share, the platform the rest, the expert nothing
        if (Status == ReviewCaseStatus.DeliveryOverdue)
        {
            var refund = Fee * NoDeliveryRefundPct / 100;
            return new(refund, Fee - refund, 0);
        }
        if (DisputeRefundPct > 0)
        {
            return UpheldSplit(DisputeRefundPct.Value);
        }
        // Late but delivered (2026-11-20): the refund comes out of the platform's share, the expert keeps theirs
        return DeliveredSplit(LateRefundPct);
    }

    /// <summary>What deciding the open dispute at refundPct would pay each party, as DecideDispute then Settle.</summary>
    public ReviewSettlement DisputeSplit(ReviewDispute dispute, short refundPct) =>
        refundPct <= 0 ? DeliveredSplit(LateRefundPct)
        : dispute.Reason == ReviewDispute.SeriousBreach ? UpheldSplit(100)
        : UpheldSplit(refundPct);

    /// <summary>The split of an upheld dispute refunding disputePct (at least the late refund).</summary>
    public ReviewSettlement UpheldSplit(short disputePct)
    {
        var refund = Fee * Math.Max(LateRefundPct, disputePct) / 100;
        // Contract 1.4 (Trí 26/12, option A): an upheld dispute is a price cut (BLDS art. 519(4)), so the
        // platform takes its booked share of what is left and the expert the rest; before it the expert got nothing
        if (UpheldDisputeKeepsExpertShare)
        {
            var platform = (Fee - refund) * PlatformFeePct / 100;
            return new(refund, platform, Fee - refund - platform);
        }
        return new(refund, Fee - refund, 0);
    }

    /// <summary>Signed under contract 1.4 or later, which pays the expert their share of an upheld dispute.</summary>
    private bool UpheldDisputeKeepsExpertShare =>
        Version.TryParse(AgreedContractVersion, out var agreed) && agreed >= new Version(1, 4);

    /// <summary>The split of this case if delivered with latePct back to the client (0 when on time).</summary>
    public ReviewSettlement DeliveredSplit(short latePct) =>
        ReviewSettlement.Delivered(Fee, PlatformFeePct, latePct);

    /// <summary>A percentage of the fee in VND, rounded down like every split.</summary>
    public long ShareOf(short pct) => Fee * pct / 100;

    /// <summary>
    /// How the fee ended up, once the case is over: the split for a delivered, terminated or undelivered case, a
    /// full refund for one the expert never took; null while it runs or when nothing was paid.
    /// </summary>
    public ReviewSettlement? Outcome() =>
        Status switch
        {
            ReviewCaseStatus.Completed
            or ReviewCaseStatus.AutoConfirmed
            or ReviewCaseStatus.Resolved
            or ReviewCaseStatus.Terminated
            or ReviewCaseStatus.DeliveryOverdue => Settle(),
            ReviewCaseStatus.ExpertDeclined
            or ReviewCaseStatus.ExpertTimeout
            or ReviewCaseStatus.Withdrawn => new(Fee, 0, 0),
            _ => null,
        };

    /// <summary>
    /// Which rule decided the split of a settled case, for the settlement statement; null for a normal completion
    /// without any refund. Each code names one rule frozen at booking, so the client and the expert see why.
    /// </summary>
    public string? RefundReason() =>
        Status switch
        {
            ReviewCaseStatus.Withdrawn => "CLIENT_WITHDREW",
            ReviewCaseStatus.ExpertDeclined when DeclineReason == ExpertLocked => ExpertLocked,
            ReviewCaseStatus.ExpertDeclined when DeclineReason == FieldRevoked => FieldRevoked,
            ReviewCaseStatus.ExpertTimeout => "EXPERT_TIMEOUT",
            // Handed back within the return window: no violation
            ReviewCaseStatus.ExpertDeclined when WasReturned => ExpertReturned,
            // Accepted first, then reported as impossible to complete
            ReviewCaseStatus.ExpertDeclined when AcceptedAt is not null => "EXPERT_WITHDREW",
            // Closed by the system before an answer: the expert filled up or the service was suspended
            ReviewCaseStatus.ExpertDeclined when DeclineReason == ExpertFull => "EXPERT_FULL",
            ReviewCaseStatus.ExpertDeclined when DeclineReason == ServiceSuspended =>
                "SERVICE_SUSPENDED",
            ReviewCaseStatus.ExpertDeclined => "EXPERT_DECLINED",
            ReviewCaseStatus.DeliveryOverdue => "NO_DELIVERY",
            // The shares frozen at booking apply even when the client's own share is 0
            ReviewCaseStatus.Terminated when TerminationReason == UserNonResponse =>
                "CLIENT_NO_RESPONSE",
            ReviewCaseStatus.Resolved when DisputeRefundPct > 0 => "DISPUTE_UPHELD",
            _ when LateRefundPct >= 100 => "LATE_FULL_REFUND",
            _ when LateRefundPct > 0 => "LATE_DELIVERY",
            _ => null,
        };

    /// <summary>
    /// Moves an overdue case to its timeout status (used by the crons). Returns null when nothing is
    /// overdue, so a cron that runs twice changes nothing.
    /// </summary>
    public ReviewStatusHistory? ExpireIfOverdue(DateTimeOffset now, WorkCalendar? calendar = null)
    {
        var status = Status switch
        {
            ReviewCaseStatus.AwaitingPayment when now >= PaymentDeadline =>
                ReviewCaseStatus.CancelledUnpaid,
            // Paid but never accepted: the caller refunds the client in full. A decline or system close whose
            // refund failed (reason kept) closes as declined, not as unanswered
            ReviewCaseStatus.PendingExpertResponse when now >= ResponseDeadline => DeclineReason
                is null
                ? ReviewCaseStatus.ExpertTimeout
                : ReviewCaseStatus.ExpertDeclined,
            ReviewCaseStatus.AwaitingAcceptance when now >= AcceptanceDeadline =>
                ReviewCaseStatus.AutoConfirmed,
            // Not delivered by the last late hour: the caller settles the frozen no-delivery split
            ReviewCaseStatus.InReview when now >= CancelAt(calendar) =>
                ReviewCaseStatus.DeliveryOverdue,
            _ => null,
        };
        if (status is null)
        {
            return null;
        }
        if (status == ReviewCaseStatus.AutoConfirmed)
        {
            CompletedAt = now;
        }
        var note = status == ReviewCaseStatus.ExpertDeclined ? DeclineReason : null;
        return MoveTo(status, null, note, now);
    }

    /// <summary>Ends the case when the requester did not answer in time; null when not overdue.</summary>
    public ReviewStatusHistory? TerminateForNoResponse(InfoRequest request, DateTimeOffset now)
    {
        if (
            Status != ReviewCaseStatus.AwaitingUserInformation
            || request.ReviewCaseId != Id
            || !request.Expire(now)
        )
        {
            return null;
        }
        TerminationReason = UserNonResponse;
        CompletedAt = now;
        return MoveTo(ReviewCaseStatus.Terminated, null, UserNonResponse, now);
    }

    /// <summary>
    /// How the expert was paid without giving a result: USER_NON_RESPONSE (the client went silent on a question),
    /// CANNOT_VERIFY (the client kept that result), or null. A dispute is left out: an admin already judged it.
    /// </summary>
    public string? EasyPayKind =>
        TerminationReason == UserNonResponse ? UserNonResponse
        : Result == CannotVerify
        && Status is ReviewCaseStatus.Completed or ReviewCaseStatus.AutoConfirmed
            ? CannotVerify
        : null;

    /// <summary>The system report for staff about this case and the earlier ones of the same kind.</summary>
    public ExpertReport ReportEasyPay(IReadOnlyList<Guid> earlier, DateTimeOffset now)
    {
        var what =
            EasyPayKind == UserNonResponse
                ? "kết thúc vì khách hàng không trả lời câu hỏi của chuyên gia"
                : "có kết quả \"chưa thể xác minh\"";
        // The same short code the pages show, so staff can look the cases up
        var codes = string.Join(
            ", ",
            earlier.Take(20).Select(x => $"RC-{x.ToString()[^8..].ToUpperInvariant()}")
        );
        return ExpertReport.Create(
            Id,
            ExpertUserId,
            Guid.Empty,
            $"Hệ thống: {earlier.Count + 1} hồ sơ của chuyên gia trong {EasyPayDays} ngày {what} mà chuyên gia vẫn được trả phí. Hãy xem có cố ý hay không. Các hồ sơ trước: {codes}",
            now
        );
    }

    /// <summary>The client kept a VERIFIED result: accepted, auto-confirmed, or kept after a rejected dispute.</summary>
    public bool VerifiedOutcome =>
        Result == Verified
        && (
            Status is ReviewCaseStatus.Completed or ReviewCaseStatus.AutoConfirmed
            || (Status == ReviewCaseStatus.Resolved && DisputeRefundPct == 0)
        );
}
