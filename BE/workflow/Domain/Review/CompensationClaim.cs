using Caps.Common.Domain;

namespace Caps.Workflow.Domain.Review;

/// <summary>
/// A client's claim for damage the tax authority found after the case ended; at most one per case, apart
/// from refused ones. The platform checks the papers, keeps the evidence and records each side. It never decides the
/// amount and moves no money: the parties agree, or go to mediation or court with the exported case.
/// </summary>
public sealed class CompensationClaim
{
    public const string Submitted = "SUBMITTED";

    /// <summary>The papers were not enough; the client may send a new claim.</summary>
    public const string Rejected = "REJECTED";
    public const string AwaitingExpert = "AWAITING_EXPERT";
    public const string Negotiating = "NEGOTIATING";
    public const string Closed = "CLOSED";

    /// <summary>
    /// Working days the admin has to check the papers, published as the first response time (Decree 248 art. 7(3),
    /// Trí 27/12). Shown to both sides and flagged when missed; nothing happens on its own.
    /// </summary>
    public const int WorkingDaysToCheck = 2;

    /// <summary>
    /// Years after the case ended the client may still claim (Trí 27/12): the tax authority collects tax and late
    /// interest up to 10 years back (Tax Administration Law 108/2025 art. 44(8)), and the evidence is kept as long.
    /// </summary>
    public const int YearsToClaim = 10;

    /// <summary>
    /// Refused claims a case may have (Trí 2026-12-31): after the third refusal the client takes it to mediation
    /// or court instead of sending the same papers again.
    /// </summary>
    public const int MaxRejected = 3;

    /// <summary>Whether a case whose claims were refused this many times may still send one.</summary>
    public static bool CanSendAgain(int rejected) => rejected < MaxRejected;

    /// <summary>Working days the expert has to answer once the papers are checked.</summary>
    public const int WorkingDaysToReply = 5;

    /// <summary>Calendar days the parties negotiate, from the expert's answer or the end of its deadline.</summary>
    public const int NegotiationDays = 30;

    /// <summary>Largest amount per line, in VND: a typing slip, not a legal cap.</summary>
    public const long MaxAmount = 1_000_000_000_000;

    private CompensationClaim() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid ReviewCaseId { get; private set; }
    public string Status { get; private set; } = Submitted;
    public string Description { get; private set; } = default!;

    /// <summary>What counts as damage, in VND. The original tax does not: the client owed it anyway.</summary>
    public long FineAmount { get; private set; }
    public long LateInterestAmount { get; private set; }
    public long FixingCostAmount { get; private set; }

    /// <summary>The tax authority's document, stored with the case's files and their hash.</summary>
    public Guid DocumentId { get; private set; }
    public string DocumentName { get; private set; } = default!;
    public DateTimeOffset SubmittedAt { get; private set; }

    public Guid? CheckedBy { get; private set; }
    public DateTimeOffset? CheckedAt { get; private set; }
    public string? CheckNote { get; private set; }
    public DateTimeOffset? ReplyDueBy { get; private set; }
    public string? ExpertReply { get; private set; }
    public DateTimeOffset? ExpertReplyAt { get; private set; }

    /// <summary>What a second expert said, on claims from before 2026-12-21; no longer asked for.</summary>
    public string? SecondOpinion { get; }
    public DateTimeOffset? SecondOpinionAt { get; }
    public DateTimeOffset? NegotiateBy { get; private set; }

    /// <summary>True when the parties settled; false when they go to mediation or court.</summary>
    public bool? Agreed { get; private set; }
    public string? OutcomeNote { get; private set; }
    public Guid? ClosedBy { get; private set; }
    public DateTimeOffset? ClosedAt { get; private set; }

    // Only ReviewCase creates and moves claims, so the file access it grants always matches
    internal static CompensationClaim Create(
        Guid reviewCaseId,
        string description,
        ClaimAmounts amounts,
        ReviewAttachment document,
        DateTimeOffset now
    )
    {
        long[] lines = [amounts.Fine, amounts.LateInterest, amounts.FixingCost];
        if (lines.Any(x => x is < 0 or > MaxAmount) || lines.Sum() == 0)
        {
            throw WorkflowErrors.ClaimAmountInvalid(MaxAmount);
        }
        return new()
        {
            ReviewCaseId = reviewCaseId,
            Description = description,
            FineAmount = amounts.Fine,
            LateInterestAmount = amounts.LateInterest,
            FixingCostAmount = amounts.FixingCost,
            DocumentId = document.Id,
            DocumentName = document.FileName,
            SubmittedAt = now,
        };
    }

    internal void Check(
        Guid adminUserId,
        bool accepted,
        string? note,
        DateTimeOffset now,
        WorkCalendar calendar
    )
    {
        Ensure(Status == Submitted);
        Status = accepted ? AwaitingExpert : Rejected;
        CheckedBy = adminUserId;
        CheckedAt = now;
        CheckNote = note;
        ReplyDueBy = accepted ? calendar.AddWorkingDays(now, WorkingDaysToReply) : null;
    }

    /// <summary>When the admin should have checked the papers; null once they did.</summary>
    public DateTimeOffset? CheckDueBy(WorkCalendar calendar) =>
        Status == Submitted ? calendar.AddWorkingDays(SubmittedAt, WorkingDaysToCheck) : null;

    /// <summary>The deadline the admin must hear about: papers left unchecked, or the 30 days over. Null if none.</summary>
    public (string Step, DateTimeOffset Due)? PassedDeadline(
        DateTimeOffset now,
        WorkCalendar calendar
    ) =>
        Status switch
        {
            Submitted when CheckDueBy(calendar) is { } due && due <= now => (
                ReviewCase.ClaimCheckDue,
                due
            ),
            Negotiating when NegotiateBy is { } due && due <= now => (
                ReviewCase.ClaimNegotiationEnded,
                due
            ),
            _ => null,
        };

    // The answer starts the negotiation; a late one still counts and does not start it again
    internal bool Reply(string reply, DateTimeOffset now)
    {
        Ensure(Status is AwaitingExpert or Negotiating && ExpertReply is null);
        ExpertReply = reply;
        ExpertReplyAt = now;
        if (Status == Negotiating)
        {
            return false;
        }
        Negotiate(now);
        return true;
    }

    // Silence admits nothing (2026-12-21): the parties negotiate all the same. False while the expert may still answer,
    // or once the claim moved on
    internal bool GoOnWithoutReply(DateTimeOffset now)
    {
        if (Status != AwaitingExpert || now < ReplyDueBy)
        {
            return false;
        }
        Negotiate(now);
        return true;
    }

    private void Negotiate(DateTimeOffset now)
    {
        Status = Negotiating;
        NegotiateBy = now.AddDays(NegotiationDays);
    }

    internal void Close(Guid adminUserId, bool agreed, string note, DateTimeOffset now)
    {
        Ensure(Status == Negotiating);
        Status = Closed;
        Agreed = agreed;
        OutcomeNote = note;
        ClosedBy = adminUserId;
        ClosedAt = now;
    }

    private void Ensure(bool allowed)
    {
        if (!allowed)
        {
            throw WorkflowErrors.ClaimStatusInvalid(Status);
        }
    }
}

/// <summary>The damage a client claims, in VND.</summary>
public sealed record ClaimAmounts(long Fine, long LateInterest, long FixingCost);
