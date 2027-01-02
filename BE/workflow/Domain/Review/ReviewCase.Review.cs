using Caps.Common.Domain;

namespace Caps.Workflow.Domain.Review;

// The review itself: payment, the expert answering, questions to the client, delivery, confirmation
public sealed partial class ReviewCase
{
    /// <summary>
    /// The expert takes the paid request and the review starts, due one working day later whatever turnaround the
    /// expert advertised; the handler adds one to their active cases.
    /// </summary>
    public ReviewStatusHistory Accept(
        Guid expertProfileId,
        Guid actorUserId,
        DateTimeOffset now,
        WorkCalendar? calendar = null
    )
    {
        EnsureExpert(expertProfileId);
        EnsureStep(ReviewCaseStatus.PendingExpertResponse, ResponseDeadline, now);
        // The expert may take back their own decline kept while billing was down, never a system close
        if (DeclineReason is ExpertFull or ServiceSuspended or FieldRevoked or ExpertLocked)
        {
            throw WorkflowErrors.CaseStatusInvalid(Status);
        }
        DeclineReason = null;
        AcceptedAt = now;
        StartedAt = now;
        DeliveryDeadline = (calendar ?? WorkCalendar.WeekendsOnly).AddWorkingDays(
            now,
            WorkingDaysToReview
        );
        return MoveTo(ReviewCaseStatus.InReview, actorUserId, null, now);
    }

    /// <summary>The expert turns the paid request down; the caller refunds the client in full.</summary>
    public ReviewStatusHistory Decline(
        Guid expertProfileId,
        Guid actorUserId,
        string? reason,
        DateTimeOffset now
    )
    {
        KeepDeclineReason(expertProfileId, reason, now);
        return MoveTo(ReviewCaseStatus.ExpertDeclined, actorUserId, DeclineReason, now);
    }

    /// <summary>
    /// Checks the expert may still decline (before the response deadline, like accepting) and keeps the reason while
    /// the request waits. The handler saves it before the refund: if billing fails, the expiry job closes the request
    /// as declined at its response deadline instead of as unanswered.
    /// </summary>
    public void KeepDeclineReason(Guid expertProfileId, string? reason, DateTimeOffset now)
    {
        EnsureExpert(expertProfileId);
        EnsureStep(ReviewCaseStatus.PendingExpertResponse, ResponseDeadline, now);
        DeclineReason = RequiredText(reason, "Decline reason");
    }

    /// <summary>
    /// The expert reports that they cannot complete an accepted case. It ends as declined (EXPERT_WITHDREW) and the
    /// caller refunds the client in full and frees the slot, so the client never waits out the late rule. After
    /// NoticeDeadline it counts as not delivering; while the client owes an answer the clock stands at pausedAt.
    /// </summary>
    public ReviewStatusHistory WithdrawAccepted(
        Guid expertProfileId,
        Guid actorUserId,
        string? reason,
        DateTimeOffset now,
        WorkCalendar? calendar = null,
        DateTimeOffset? pausedAt = null
    )
    {
        EnsureExpert(expertProfileId);
        if (Status is not (ReviewCaseStatus.InReview or ReviewCaseStatus.AwaitingUserInformation))
        {
            throw WorkflowErrors.CaseStatusInvalid(Status);
        }
        DeclineReason = RequiredText(reason, "Withdraw reason");
        noticeTooLate = (pausedAt ?? now) > NoticeDeadline(calendar);
        return MoveTo(ReviewCaseStatus.ExpertDeclined, actorUserId, ExpertWithdrew, now);
    }

    // Only ViolationOf reads it, while the same request publishes the step
    private bool noticeTooLate;

    /// <summary>
    /// Until when the expert may report that they cannot complete the case without it counting as not delivered;
    /// null before acceptance and for contracts older than 1.3, which did not have this limit.
    /// </summary>
    public DateTimeOffset? NoticeDeadline(WorkCalendar? calendar = null) =>
        DeliveryDeadline is { } due
        && Version.TryParse(AgreedContractVersion, out var agreed)
        && agreed >= new Version(1, 3)
            ? WorkingHoursBefore(
                due,
                NoticeHours,
                calendar ?? WorkCalendar.WeekendsOnly,
                AcceptedAt
            )
            : null;

    /// <summary>
    /// The latest moment (in whole hours from the deadline) that still leaves `hours` working hours before it.
    /// A case accepted on a day off can be due before that many working hours have passed, which would put the
    /// moment before acceptance; then plain hours count (2026-12-20).
    /// </summary>
    public static DateTimeOffset WorkingHoursBefore(
        DateTimeOffset deadline,
        int hours,
        WorkCalendar calendar,
        DateTimeOffset? acceptedAt = null
    )
    {
        var at = deadline.AddHours(-hours);
        while (calendar.AddWorkingHours(at, hours) > deadline)
        {
            at = at.AddHours(-1);
        }
        return at < acceptedAt ? deadline.AddHours(-hours) : at;
    }

    /// <summary>
    /// The expert signs the contract the client offered at booking, just before accepting: the version must be the
    /// one the client agreed to (the current one for older cases), so both sides signed the same text.
    /// </summary>
    public void SignAsExpert(Guid actorUserId, string? contractVersion)
    {
        EnsureStatus(ReviewCaseStatus.PendingExpertResponse);
        if (
            actorUserId != ExpertUserId
            || contractVersion != (AgreedContractVersion ?? ContractVersion)
        )
        {
            throw WorkflowErrors.ContractNotAgreed();
        }
        ExpertContractVersion = contractVersion;
    }

    /// <summary>
    /// The expert hands an accepted case back without fault within ReturnWindow of accepting (U27), once the
    /// files show it is not what the booking said. It ends as declined with the note EXPERT_RETURNED, records no
    /// violation, and the caller refunds the client in full and frees the slot.
    /// </summary>
    public ReviewStatusHistory ReturnAccepted(
        Guid expertProfileId,
        Guid actorUserId,
        string? reasonCode,
        string? detail,
        DateTimeOffset now
    )
    {
        EnsureExpert(expertProfileId);
        if (Status is not (ReviewCaseStatus.InReview or ReviewCaseStatus.AwaitingUserInformation))
        {
            throw WorkflowErrors.CaseStatusInvalid(Status);
        }
        if (now > AcceptedAt + ReturnWindow)
        {
            throw WorkflowErrors.ReturnWindowClosed();
        }
        if (reasonCode == null || !ReturnReasons.ContainsKey(reasonCode))
        {
            throw WorkflowErrors.ReturnReasonInvalid();
        }
        DeclineReason = $"{reasonCode}: {RequiredText(detail, "Return detail")}";
        return MoveTo(ReviewCaseStatus.ExpertDeclined, actorUserId, ExpertReturned, now);
    }

    /// <summary>True when the expert handed the case back without fault; DeclineReason starts with the reason code.</summary>
    public bool WasReturned =>
        Status == ReviewCaseStatus.ExpertDeclined
        && AcceptedAt is not null
        && ReturnReasons.Keys.Any(r =>
            DeclineReason?.StartsWith(r + ": ", StringComparison.Ordinal) == true
        );

    /// <summary>
    /// A system report for staff once the expert has handed back ReturnAbuseCount cases within ReturnAbuseDays,
    /// so accepting only to read the files gets looked at; the reporter is empty (the system).
    /// </summary>
    public ExpertReport ReportReturns(int returns, DateTimeOffset now)
    {
        // "CODE: details", written by ReturnAccepted
        var reason = DeclineReason!.Split(": ", 2);
        return ExpertReport.Create(
            Id,
            ExpertUserId,
            Guid.Empty,
            $"Hệ thống: chuyên gia đã trả lại {returns} hồ sơ trong {ReturnAbuseDays} ngày. Lần này: {ReturnReasons[reason[0]]}: {reason[1][..Math.Min(reason[1].Length, 1500)]}",
            now
        );
    }

    /// <summary>
    /// The client takes the request back before the expert answers. Unpaid, it ends like an unpaid case that
    /// expired (the expert never saw it); paid, it is WITHDRAWN and the caller refunds the fee in full.
    /// </summary>
    public ReviewStatusHistory Withdraw(Guid requesterUserId, DateTimeOffset now)
    {
        EnsureRequester(requesterUserId);
        var next = Status switch
        {
            ReviewCaseStatus.AwaitingPayment => ReviewCaseStatus.CancelledUnpaid,
            ReviewCaseStatus.PendingExpertResponse => ReviewCaseStatus.Withdrawn,
            _ => throw WorkflowErrors.CaseStatusInvalid(Status),
        };
        return MoveTo(next, requesterUserId, ClientWithdrew, now);
    }

    /// <summary>
    /// The expert can no longer answer this paid request (EXPERT_FULL, SERVICE_SUSPENDED): the system closes it as
    /// declined and the caller refunds the client in full.
    /// </summary>
    public ReviewStatusHistory CloseUnanswered(string reason, DateTimeOffset now)
    {
        KeepCloseReason(reason);
        return MoveTo(ReviewCaseStatus.ExpertDeclined, null, reason, now);
    }

    /// <summary>The system's reason for closing a waiting request, kept before its refund like KeepDeclineReason.</summary>
    public void KeepCloseReason(string reason)
    {
        EnsureStatus(ReviewCaseStatus.PendingExpertResponse);
        DeclineReason = reason;
    }

    /// <summary>Throws unless the case still waits for payment and its payment deadline has not passed.</summary>
    public void EnsureCanPay(DateTimeOffset now) =>
        EnsureStep(ReviewCaseStatus.AwaitingPayment, PaymentDeadline, now);

    /// <summary>
    /// Billing confirmed the money; the expert now has the response window to accept. A late payment
    /// throws, so the caller refunds it.
    /// </summary>
    public ReviewStatusHistory ConfirmPayment(DateTimeOffset now, WorkCalendar? calendar = null)
    {
        EnsureStep(ReviewCaseStatus.AwaitingPayment, PaymentDeadline, now);
        PaidAt = now;
        ResponseDeadline = (calendar ?? WorkCalendar.WeekendsOnly).AddWorkingDays(
            now,
            WorkingDaysToRespond
        );
        return MoveTo(ReviewCaseStatus.PendingExpertResponse, null, null, now);
    }

    public (InfoRequest Request, ReviewStatusHistory History) RequestInformation(
        Guid expertProfileId,
        Guid actorUserId,
        string? message,
        DateTimeOffset now,
        WorkCalendar? calendar = null
    )
    {
        EnsureExpert(expertProfileId);
        EnsureStep(ReviewCaseStatus.InReview, DeliveryDeadline, now);
        // The clock pauses while the client answer, so unlimited question would stretch the deadline forever
        if (InfoRequestCount >= MaxInfoRequests)
        {
            throw WorkflowErrors.InfoRequestLimit(MaxInfoRequests);
        }
        var request = InfoRequest.Create(
            Id,
            actorUserId,
            RequiredText(message, "Message"),
            (calendar ?? WorkCalendar.WeekendsOnly).AddWorkingDays(now, NoResponseDays),
            now
        );
        InfoRequestCount++;
        InfoRequests.Add(request);
        return (request, MoveTo(ReviewCaseStatus.AwaitingUserInformation, actorUserId, null, now));
    }

    /// <summary>
    /// The requester answers; the delivery deadline moves back by the working time spent waiting, so it never lands
    /// on a day off and a weekend is not added twice.
    /// </summary>
    public ReviewStatusHistory ProvideInformation(
        InfoRequest request,
        Guid requesterUserId,
        string? message,
        DateTimeOffset now,
        WorkCalendar? calendar = null,
        bool sentFiles = false
    )
    {
        EnsureRequester(requesterUserId);
        EnsureStatus(ReviewCaseStatus.AwaitingUserInformation);
        if (request.ReviewCaseId != Id)
        {
            throw WorkflowErrors.ReviewCaseNotFound();
        }
        // Files sent after the question are an answer too; the client still presses send (2026-12-23)
        request.Answer(
            sentFiles ? OptionalText(message, "Answer") : RequiredText(message, "Answer"),
            now
        );
        // ponytail: rounded up to a whole hour, as WorkCalendar adds whole hours; give it a TimeSpan for exact minutes
        var days = calendar ?? WorkCalendar.WeekendsOnly;
        var waited = 0;
        while (days.AddWorkingHours(request.CreatedAt, waited) < now)
        {
            waited++;
        }
        DeliveryDeadline = days.AddWorkingHours(DeliveryDeadline!.Value, waited);
        return MoveTo(ReviewCaseStatus.InReview, requesterUserId, null, now);
    }

    /// <summary>
    /// Saves the expert's draft revision; it goes out with the delivery unless replaced. During a fix it is kept
    /// apart from the delivered revision, which stays as the client received it. A press of "Lưu nháp" (manual)
    /// also returns the log entry; a case without a template has no revision, so a manual save may send none.
    /// </summary>
    public DraftSave? SaveRevision(
        Guid expertProfileId,
        string? revisedContent,
        DateTimeOffset now,
        bool manual = false
    )
    {
        EnsureExpert(expertProfileId);
        if (
            Status
            is not (
                ReviewCaseStatus.InReview
                or ReviewCaseStatus.AwaitingUserInformation
                or ReviewCaseStatus.AwaitingFix
            )
        )
        {
            throw WorkflowErrors.CaseStatusInvalid(Status);
        }
        if (revisedContent is not null || !manual)
        {
            if (revisedContent is null || !IsJsonObject(revisedContent))
            {
                throw WorkflowErrors.RevisedContentInvalid();
            }
            if (Status == ReviewCaseStatus.AwaitingFix)
            {
                FixDraft = revisedContent;
            }
            else
            {
                RevisedContent = revisedContent;
            }
            UpdatedAt = now;
        }
        return manual ? new DraftSave(Id, now) : null;
    }

    /// <summary>
    /// The expert delivers: the review, or (AWAITING_FIX) the answer to the client's fix request with one reply per
    /// listed error. The document keeps each delivery as its own locked version.
    /// </summary>
    public ReviewStatusHistory Deliver(
        Guid expertProfileId,
        Guid actorUserId,
        string? result,
        string? summary,
        string? cannotVerifyReason,
        string[]? citations,
        bool attested,
        DateTimeOffset now,
        string? revisedContent = null,
        WorkCalendar? calendar = null,
        FixReply[]? fixReplies = null
    )
    {
        EnsureExpert(expertProfileId);
        var fixing = Status == ReviewCaseStatus.AwaitingFix;
        if (fixing)
        {
            EnsureStep(ReviewCaseStatus.AwaitingFix, FixDeadline, now);
        }
        else
        {
            EnsureStep(ReviewCaseStatus.InReview, CancelAt(calendar), now);
        }
        if (result is not (Verified or CannotVerify))
        {
            throw WorkflowErrors.ResultInvalid();
        }
        if (!attested)
        {
            throw WorkflowErrors.AttestationRequired();
        }
        // Validate everything before changing state
        var text = RequiredText(summary, "Review summary");
        var reason =
            result == CannotVerify
                ? RequiredText(cannotVerifyReason, "Cannot-verify reason")
                : null;
        // Citations and the revised document reach the client too, so they get the same contact check (2026-12-23)
        // Too long is refused before the contact mask reads it, as in RequiredText
        if ((citations ?? []).Any(x => x?.Trim().Length > MaxCitationLength))
        {
            throw WorkflowErrors.CitationsInvalid();
        }
        var sources = (citations ?? [])
            .Select(x => ContactText.Hide(x.Trim()))
            .Where(x => x.Length > 0)
            .ToArray();
        if (
            (result == Verified && sources.Length == 0)
            || sources.Length > MaxCitations
            || sources.Any(x => x.Length > MaxCitationLength)
        )
        {
            throw WorkflowErrors.CitationsInvalid();
        }
        if (revisedContent is not null && !IsJsonObject(revisedContent))
        {
            throw WorkflowErrors.RevisedContentInvalid();
        }
        var content = revisedContent ?? FixDraft ?? RevisedContent;
        if (fixing)
        {
            var answered = AnswerFix(fixReplies);
            // "Fixed" over the very same result misleads the client and spends their only fix round (2026-12-20)
            if (
                answered.Any(x => x.Fixed == true)
                && result == Result
                && text == ReviewSummary
                && reason == CannotVerifyReason
                && sources.SequenceEqual(Citations)
                && SameJson(content, RevisedContent)
            )
            {
                throw WorkflowErrors.FixUnchanged();
            }
            FixItems = answered;
            FixedAt = now;
        }
        else
        {
            var due = DeliveryDeadline!.Value;
            LateRefundPct =
                now <= due ? (short)0
                : now
                <= (calendar ?? WorkCalendar.WeekendsOnly).AddWorkingHours(due, LatePenaltyHours)
                    ? LatePenaltyPct
                : (short)100;
            DeliveredAt = now;
        }
        Result = result;
        ReviewSummary = text;
        CannotVerifyReason = reason;
        Citations = sources;
        RevisedContent = content;
        AcceptanceDeadline = (calendar ?? WorkCalendar.WeekendsOnly).AddWorkingDays(
            now,
            WorkingDaysToAccept
        );
        return MoveTo(ReviewCaseStatus.AwaitingAcceptance, actorUserId, AttestationNote, now);
    }

    public ReviewStatusHistory Confirm(Guid requesterUserId, DateTimeOffset now)
    {
        EnsureRequester(requesterUserId);
        EnsureStatus(ReviewCaseStatus.AwaitingAcceptance);
        CompletedAt = now;
        return MoveTo(ReviewCaseStatus.Completed, requesterUserId, null, now);
    }
}
