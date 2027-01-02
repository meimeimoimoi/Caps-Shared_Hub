using Caps.Common.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.UnitTests;

/// <summary>The compensation claim after acceptance: who may act when, and the file access it gives the expert.</summary>
public sealed class CompensationClaimTests
{
    // A Tuesday
    private static readonly DateTimeOffset Now = new(2026, 12, 15, 2, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset Later = Now.AddDays(60);
    private static readonly Guid Profile = Guid.NewGuid();
    private static readonly Guid Expert = Guid.NewGuid();
    private static readonly Guid Client = Guid.NewGuid();
    private static readonly Guid Admin = Guid.NewGuid();
    private static readonly byte[] Pdf = [.. "%PDF-1.7 decision"u8];
    private static readonly ClaimAmounts Damage = new(5_000_000, 320_000, 0);

    private static ReviewCase Delivered()
    {
        var reviewCase = Accepted();
        reviewCase.Deliver(
            Profile,
            Expert,
            ReviewCase.Verified,
            "Result",
            null,
            ["Article 9, CIT Law"],
            true,
            Now
        );
        return reviewCase;
    }

    private static ReviewCase Accepted()
    {
        var reviewCase = ReviewCase
            .Request(
                Client,
                null,
                Guid.NewGuid(),
                Guid.NewGuid(),
                Offers.Sample(Profile, Expert),
                "Check my CIT return",
                null,
                ReviewCase.ContractVersion,
                Now
            )
            .Case;
        reviewCase.ConfirmPayment(Now);
        reviewCase.Accept(Profile, Expert, Now);
        return reviewCase;
    }

    private static (ReviewCase Case, CompensationClaim Claim) Claimed()
    {
        var reviewCase = Delivered();
        reviewCase.Confirm(Client, Now);
        return (reviewCase, Submit(reviewCase));
    }

    private static CompensationClaim Submit(
        ReviewCase reviewCase,
        CompensationClaim? latest = null,
        ClaimAmounts? amounts = null,
        Guid? by = null
    ) =>
        reviewCase
            .SubmitClaim(
                by ?? Client,
                "Fined for a wrong rate",
                amounts ?? Damage,
                "decision.pdf",
                Pdf,
                latest,
                Later
            )
            .Claim;

    [Fact]
    public void Only_the_client_claims_and_only_after_the_result_was_accepted()
    {
        var reviewCase = Delivered();
        Assert.Equal("CASE_STATUS_INVALID", Errors.CodeOf(() => Submit(reviewCase)));

        reviewCase.Confirm(Client, Now);
        Assert.Equal("REVIEW_CASE_NOT_FOUND", Errors.CodeOf(() => Submit(reviewCase, by: Expert)));
        var claim = Submit(reviewCase);
        Assert.Equal("CLAIM_EXISTS", Errors.CodeOf(() => Submit(reviewCase, claim)));
        // The case itself stays as it was settled
        Assert.Equal(ReviewCaseStatus.Completed, reviewCase.Status);
    }

    [Fact]
    public void A_missed_tax_deadline_is_claimed_when_the_expert_never_delivered_or_withdrew()
    {
        var undelivered = Accepted();
        undelivered.ExpireIfOverdue(Later);
        Assert.Equal(ReviewCaseStatus.DeliveryOverdue, undelivered.Status);
        var claim = Submit(undelivered);
        undelivered.CheckClaim(claim, Admin, true, null, Later);
        undelivered.EnsureFilesOpenableBy(Expert, Later);

        var withdrawn = Accepted();
        withdrawn.WithdrawAccepted(Profile, Expert, "Ill", Now);
        Assert.Equal(CompensationClaim.Submitted, Submit(withdrawn).Status);
    }

    [Fact]
    public void A_case_handed_back_declined_or_lost_by_the_clients_silence_is_not_claimable()
    {
        var returned = Accepted();
        returned.ReturnAccepted(Profile, Expert, "FILES_UNREADABLE", "Password needed", Now);
        Assert.Equal("CASE_STATUS_INVALID", Errors.CodeOf(() => Submit(returned)));

        var silent = Accepted();
        var question = silent.RequestInformation(Profile, Expert, "Ledger?", Now).Request;
        silent.TerminateForNoResponse(question, Later);
        Assert.Equal(ReviewCaseStatus.Terminated, silent.Status);
        Assert.Equal("CASE_STATUS_INVALID", Errors.CodeOf(() => Submit(silent)));
    }

    [Theory]
    [InlineData(0, 0, 0)]
    [InlineData(-1, 5, 0)]
    [InlineData(CompensationClaim.MaxAmount + 1, 0, 0)]
    public void A_claim_needs_real_amounts(long fine, long interest, long cost)
    {
        var reviewCase = Delivered();
        reviewCase.Confirm(Client, Now);

        Assert.Equal(
            "CLAIM_AMOUNT_INVALID",
            Errors.CodeOf(() => Submit(reviewCase, amounts: new(fine, interest, cost)))
        );
    }

    [Fact]
    public void Refused_papers_need_a_reason_and_can_be_sent_again()
    {
        var (reviewCase, claim) = Claimed();
        Assert.Equal(
            "TEXT_REQUIRED",
            Errors.CodeOf(() => reviewCase.CheckClaim(claim, Admin, false, " ", Later))
        );

        reviewCase.CheckClaim(claim, Admin, false, "Not the final decision", Later);

        Assert.Equal(CompensationClaim.Rejected, claim.Status);
        Assert.False(reviewCase.ClaimOpen);
        Assert.Equal(CompensationClaim.Submitted, Submit(reviewCase, claim).Status);
    }

    [Fact]
    public void A_case_takes_at_most_three_refused_claims()
    {
        var (reviewCase, claim) = Claimed();
        reviewCase.CheckClaim(claim, Admin, false, "Not the final decision", Later);
        CompensationClaim Again(int refused) =>
            reviewCase
                .SubmitClaim(
                    Client,
                    "Fined again",
                    Damage,
                    "decision.pdf",
                    Pdf,
                    claim,
                    Later,
                    rejectedBefore: refused
                )
                .Claim;

        Assert.Equal(CompensationClaim.Submitted, Again(2).Status);
        Assert.Equal("CLAIM_LIMIT_REACHED", Errors.CodeOf(() => Again(3)));
    }

    [Fact]
    public void Accepting_needs_a_note_when_the_client_also_claims_on_another_case()
    {
        var (reviewCase, claim) = Claimed();
        Assert.Equal(
            "TEXT_REQUIRED",
            Errors.CodeOf(() =>
                reviewCase.CheckClaim(claim, Admin, true, " ", Later, claimsElsewhere: true)
            )
        );

        reviewCase.CheckClaim(
            claim,
            Admin,
            true,
            "The other claim is for the 2025 return",
            Later,
            claimsElsewhere: true
        );

        Assert.Equal(CompensationClaim.AwaitingExpert, claim.Status);
    }

    [Fact]
    public void The_expert_cannot_tell_an_unchecked_claim_exists()
    {
        var (reviewCase, claim) = Claimed();

        Assert.Equal(
            "CLAIM_NOT_FOUND",
            Errors.CodeOf(() => reviewCase.ReplyToClaim(claim, Expert, "Not mine", Later))
        );
    }

    [Fact]
    public void The_expert_opens_the_files_again_only_while_a_checked_claim_runs()
    {
        var (reviewCase, claim) = Claimed();
        void Open() => reviewCase.EnsureFilesOpenableBy(Expert, Later);
        Assert.Equal("ATTACHMENT_NOT_FOUND", Errors.CodeOf(Open));

        reviewCase.CheckClaim(claim, Admin, true, null, Later);
        Open();
        reviewCase.ReplyToClaim(claim, Expert, "The rate was my mistake", Later);
        reviewCase.CloseClaim(claim, Admin, true, "Expert pays 5,320,000 VND", Later);

        Assert.True(claim.Agreed);
        Assert.Equal("ATTACHMENT_NOT_FOUND", Errors.CodeOf(Open));
    }

    [Fact]
    public void An_answer_or_its_deadline_starts_the_30_days_and_silence_admits_nothing()
    {
        var (reviewCase, claim) = Claimed();
        reviewCase.CheckClaim(claim, Admin, true, null, Later);
        Assert.Equal(WorkCalendar.WeekendsOnly.AddWorkingDays(Later, 5), claim.ReplyDueBy);
        Assert.Null(
            reviewCase.NegotiateWithoutReply(claim, claim.ReplyDueBy!.Value.AddMinutes(-1))
        );
        // Without an answer there is nothing the parties could have agreed on
        Assert.Equal(
            "CLAIM_STATUS_INVALID",
            Errors.CodeOf(() => reviewCase.CloseClaim(claim, Admin, true, "Settled", Later))
        );

        var due = claim.ReplyDueBy!.Value;
        var moved = reviewCase.NegotiateWithoutReply(claim, due)!;
        Assert.Equal((ReviewCase.ClaimNegotiating, null), (moved.ToStatus, moved.ActorUserId));
        Assert.Equal(due.AddDays(30), claim.NegotiateBy);
        Assert.Null(claim.ExpertReply);
        Assert.Null(claim.Agreed);
        Assert.Null(reviewCase.NegotiateWithoutReply(claim, due));

        // A late answer is still heard, without starting the 30 days over
        reviewCase.ReplyToClaim(claim, Expert, "Too late", due.AddDays(1));
        Assert.Equal("Too late", claim.ExpertReply);
        Assert.Equal(due.AddDays(30), claim.NegotiateBy);

        var closed = reviewCase.CloseClaim(claim, Admin, false, "Going to court", due);
        Assert.Equal(ReviewCase.ClaimClosed, closed.ToStatus);
        Assert.False(claim.Agreed);
        // A claim is settled by contract, so it adds no violation points by itself
        Assert.Null(reviewCase.ViolationOf(closed));
    }

    // 2026-12-30: the admin hears when the papers were not checked in time and when the 30 days end
    [Fact]
    public void The_admin_is_reminded_of_a_missed_check_and_the_end_of_the_30_days()
    {
        var calendar = WorkCalendar.WeekendsOnly;
        var (reviewCase, claim) = Claimed();
        var checkDue = claim.CheckDueBy(calendar)!.Value;
        Assert.Null(reviewCase.ClaimDeadlinePassed(claim, checkDue.AddMinutes(-1), calendar));
        var late = reviewCase.ClaimDeadlinePassed(claim, checkDue, calendar)!;
        Assert.Equal((ReviewCase.ClaimCheckDue, null), (late.ToStatus, late.ActorUserId));
        Assert.Equal(CompensationClaim.Submitted, claim.Status);

        reviewCase.CheckClaim(claim, Admin, true, null, checkDue);
        Assert.Null(reviewCase.ClaimDeadlinePassed(claim, checkDue.AddDays(10), calendar));
        reviewCase.ReplyToClaim(claim, Expert, "Not my fault", checkDue);
        var ends = claim.NegotiateBy!.Value;
        Assert.Null(reviewCase.ClaimDeadlinePassed(claim, ends.AddMinutes(-1), calendar));
        Assert.Equal(
            ReviewCase.ClaimNegotiationEnded,
            reviewCase.ClaimDeadlinePassed(claim, ends, calendar)!.ToStatus
        );
        // The reminder closes nothing: only the admin records the outcome
        Assert.Equal(CompensationClaim.Negotiating, claim.Status);
        reviewCase.CloseClaim(claim, Admin, true, "Settled", ends);
        Assert.Null(reviewCase.ClaimDeadlinePassed(claim, ends.AddDays(1), calendar));
    }

    [Fact]
    public void A_claim_is_sent_within_10_years_of_the_case_end()
    {
        var reviewCase = Delivered();
        reviewCase.Confirm(Client, Now);
        var send = (DateTimeOffset at) =>
            reviewCase.SubmitClaim(Client, "Late interest", Damage, "d.pdf", Pdf, null, at, Now);

        // Tax and late interest are collected up to 10 years back, so year 7 is still in time
        Assert.Equal(CompensationClaim.Submitted, send(Now.AddYears(7)).Claim.Status);
        var late = Assert.Throws<AppException>(() => send(Now.AddYears(10)));
        Assert.Equal("CLAIM_WINDOW_CLOSED", late.Code);
    }

    [Fact]
    public void The_admin_has_2_working_days_to_check_the_papers()
    {
        var reviewCase = Delivered();
        reviewCase.Confirm(Client, Now);
        // Friday 09:00 Vietnam time: the weekend does not count, so the check is due Tuesday 09:00
        var friday = Now.AddDays(3);
        var claim = reviewCase
            .SubmitClaim(Client, "Fined", Damage, "d.pdf", Pdf, null, friday, Now)
            .Claim;

        Assert.Equal(friday.AddDays(4), claim.CheckDueBy(WorkCalendar.WeekendsOnly));
        reviewCase.CheckClaim(claim, Admin, true, null, friday.AddDays(1));
        Assert.Null(claim.CheckDueBy(WorkCalendar.WeekendsOnly));
    }
}
