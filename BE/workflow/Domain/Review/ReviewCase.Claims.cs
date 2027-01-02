using Caps.Common.Domain;

namespace Caps.Workflow.Domain.Review;

// Compensation for damage found after the case ended; the case itself stays closed
public sealed partial class ReviewCase
{
    // Steps of a claim in the case history and its events; the case's own status does not change
    public const string ClaimStepPrefix = "CLAIM_";
    public const string ClaimSubmitted = "CLAIM_SUBMITTED";
    public const string ClaimRejected = "CLAIM_REJECTED";
    public const string ClaimAccepted = "CLAIM_ACCEPTED";
    public const string ClaimReplied = "CLAIM_REPLIED";
    public const string ClaimNegotiating = "CLAIM_NEGOTIATING";
    public const string ClaimClosed = "CLAIM_CLOSED";

    // Reminders for the admin only (2026-12-30): they move nothing and decide nothing
    public const string ClaimCheckDue = "CLAIM_CHECK_DUE";
    public const string ClaimNegotiationEnded = "CLAIM_NEGOTIATION_ENDED";

    /// <summary>A checked claim is running: the expert may open the case's files again to answer it.</summary>
    public bool ClaimOpen { get; private set; }

    /// <summary>
    /// The case ended with a result the client was left with, or without one by the expert's fault (never delivered,
    /// or withdrew after accepting), which can make the client miss a tax deadline. A case handed back in the return
    /// window, or ended by the client's silence, is nobody's damage to claim.
    /// </summary>
    public bool Claimable =>
        Status
            is ReviewCaseStatus.Completed
                or ReviewCaseStatus.AutoConfirmed
                or ReviewCaseStatus.Resolved
                or ReviewCaseStatus.DeliveryOverdue
        || (Status == ReviewCaseStatus.ExpertDeclined && AcceptedAt is not null && !WasReturned);

    /// <summary>
    /// The client claims damage from a wrong, late or missing result, proved by the tax authority's document, which joins
    /// the case's files whatever their number.
    /// </summary>
    /// <param name="latest">The case's latest claim; only a refused one lets the client send another.</param>
    /// <param name="endedAt">When the case ended; the client claims within <see cref="CompensationClaim.YearsToClaim"/>
    /// years of it.</param>
    /// <param name="rejectedBefore">The case's refused claims; <see cref="CompensationClaim.MaxRejected"/> ends sending.</param>
    public (
        CompensationClaim Claim,
        ReviewAttachment Document,
        ReviewStatusHistory History
    ) SubmitClaim(
        Guid requesterUserId,
        string? description,
        ClaimAmounts amounts,
        string? fileName,
        byte[] content,
        CompensationClaim? latest,
        DateTimeOffset now,
        DateTimeOffset? endedAt = null,
        int rejectedBefore = 0
    )
    {
        EnsureRequester(requesterUserId);
        if (!Claimable)
        {
            throw WorkflowErrors.CaseStatusInvalid(Status);
        }
        if (endedAt?.AddYears(CompensationClaim.YearsToClaim) <= now)
        {
            throw WorkflowErrors.ClaimWindowClosed(CompensationClaim.YearsToClaim);
        }
        if (latest is not null && latest.Status != CompensationClaim.Rejected)
        {
            throw WorkflowErrors.ClaimExists();
        }
        if (!CompensationClaim.CanSendAgain(rejectedBefore))
        {
            throw WorkflowErrors.ClaimLimitReached(CompensationClaim.MaxRejected);
        }
        var document = ReviewAttachment.Create(Id, requesterUserId, fileName, content, now);
        var claim = CompensationClaim.Create(
            Id,
            RequiredText(description, "Description"),
            amounts,
            document,
            now
        );
        return (claim, document, ClaimStep(ClaimSubmitted, requesterUserId, null, now));
    }

    /// <summary>
    /// The admin accepts the papers and tells the expert, or refuses them with a reason. When the client claims on
    /// another case too, accepting needs a note saying the two do not cover the same damage (2026-12-20).
    /// </summary>
    public ReviewStatusHistory CheckClaim(
        CompensationClaim claim,
        Guid adminUserId,
        bool accepted,
        string? note,
        DateTimeOffset now,
        WorkCalendar? calendar = null,
        bool claimsElsewhere = false
    )
    {
        EnsureNeutral(adminUserId);
        var text =
            accepted && !claimsElsewhere
                ? OptionalText(note, "Note", fromStaff: true)
                : RequiredText(note, "Note", fromStaff: true);
        claim.Check(adminUserId, accepted, text, now, calendar ?? WorkCalendar.WeekendsOnly);
        ClaimOpen = accepted;
        return ClaimStep(accepted ? ClaimAccepted : ClaimRejected, adminUserId, text, now);
    }

    /// <summary>The expert's one answer to the claim; the parties then have 30 days to agree.</summary>
    public ReviewStatusHistory ReplyToClaim(
        CompensationClaim claim,
        Guid expertUserId,
        string? reply,
        DateTimeOffset now
    )
    {
        if (ExpertUserId != expertUserId)
        {
            throw WorkflowErrors.ReviewCaseNotFound();
        }
        // The expert sees a claim only once an admin accepted its papers, so an earlier one is not found
        if (claim.Status is CompensationClaim.Submitted or CompensationClaim.Rejected)
        {
            throw WorkflowErrors.ClaimNotFound();
        }
        var started = claim.Reply(RequiredText(reply, "Reply"), now);
        return ClaimStep(started ? ClaimNegotiating : ClaimReplied, expertUserId, null, now);
    }

    /// <summary>The expert's working days to answer ended: the 30 days start without them. Null when not due.</summary>
    public ReviewStatusHistory? NegotiateWithoutReply(
        CompensationClaim claim,
        DateTimeOffset now
    ) => claim.GoOnWithoutReply(now) ? ClaimStep(ClaimNegotiating, null, null, now) : null;

    /// <summary>
    /// A note telling the admin a claim deadline passed: the papers' check or the 30 days to agree. Null when none
    /// did; the caller records each once. The claim and the case stay as they are: a human closes the claim.
    /// </summary>
    public ReviewStatusHistory? ClaimDeadlinePassed(
        CompensationClaim claim,
        DateTimeOffset now,
        WorkCalendar calendar
    ) =>
        claim.PassedDeadline(now, calendar) is { } passed
            ? ClaimStep(passed.Step, null, null, now)
            : null;

    /// <summary>The admin records how the negotiation ended; the expert's file access ends with it.</summary>
    public ReviewStatusHistory CloseClaim(
        CompensationClaim claim,
        Guid adminUserId,
        bool agreed,
        string? note,
        DateTimeOffset now
    )
    {
        EnsureNeutral(adminUserId);
        var text = RequiredText(note, "Outcome", fromStaff: true);
        claim.Close(adminUserId, agreed, text, now);
        ClaimOpen = false;
        return ClaimStep(ClaimClosed, adminUserId, text, now);
    }

    private ReviewStatusHistory ClaimStep(
        string step,
        Guid? actorUserId,
        string? note,
        DateTimeOffset now
    ) => ReviewStatusHistory.Record(Id, Status, step, actorUserId, note, now);
}
