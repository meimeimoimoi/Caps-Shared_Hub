using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.UnitTests;

public sealed class DisputeTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 20, 8, 0, 0, TimeSpan.Zero);
    private static readonly Guid Expert = Guid.NewGuid();
    private static readonly Guid ExpertUser = Guid.NewGuid();
    private static readonly Guid Client = Guid.NewGuid();
    private static readonly Guid Admin = Guid.NewGuid();

    // The one reason that needs no fix round first; FixRoundTests covers the others
    private const string Reason = ReviewDispute.SeriousBreach;

    // Fee 1,000,000 with a 20% platform fee, delivered on time at Now: the client has 72h to accept
    private static ReviewCase Delivered()
    {
        var reviewCase = ReviewCase
            .Request(
                Client,
                "client@caps.test",
                Guid.NewGuid(),
                Guid.NewGuid(),
                Offers.Sample(Expert, ExpertUser),
                "Check my CIT return",
                null,
                ReviewCase.ContractVersion,
                Now.AddHours(-2)
            )
            .Case;
        reviewCase.ConfirmPayment(Now.AddHours(-2));
        reviewCase.Accept(Expert, ExpertUser, Now.AddHours(-1));
        reviewCase.Deliver(
            Expert,
            ExpertUser,
            ReviewCase.Verified,
            "All good",
            null,
            ["Article 9, CIT Law"],
            true,
            Now
        );
        return reviewCase;
    }

    // An ordinary complaint, opened after the fix round: upheld, it refunds half (a serious breach refunds all)
    private const string Ordinary = "OBLIGATION_NOT_MET";

    internal static void FixUsed(ReviewCase reviewCase, DateTimeOffset at) =>
        typeof(ReviewCase).GetProperty(nameof(ReviewCase.FixRequestedAt))!.SetValue(reviewCase, at);

    private static (ReviewCase Case, ReviewDispute Dispute) Disputed(string reason = Reason)
    {
        var reviewCase = Delivered();
        if (reason != ReviewDispute.SeriousBreach)
        {
            FixUsed(reviewCase, Now);
        }
        var (dispute, _) = reviewCase.OpenDispute(
            Client,
            reason,
            "The VAT part is missing",
            Now.AddHours(1)
        );
        return (reviewCase, dispute);
    }

    [Fact]
    public void The_client_disputes_a_delivery_and_auto_confirm_stops()
    {
        var reviewCase = Delivered();

        var (dispute, history) = reviewCase.OpenDispute(
            Client,
            Reason,
            "  The VAT part is missing  ",
            Now.AddHours(1)
        );

        Assert.Equal(ReviewCaseStatus.Disputed, reviewCase.Status);
        Assert.Equal(ReviewCaseStatus.AwaitingAcceptance, history.FromStatus);
        Assert.Equal(ReviewDispute.Open, dispute.Status);
        Assert.Equal("The VAT part is missing", dispute.Description);
        // Tuesday plus 2 working days is Thursday
        Assert.Equal(Now.AddHours(1).AddDays(2), dispute.DecideBy);
        // The expiry job only auto-confirms cases still awaiting acceptance
        Assert.Null(reviewCase.ExpireIfOverdue(Now.AddDays(30)));
    }

    [Fact]
    public void A_dispute_after_the_acceptance_window_is_rejected() =>
        Assert.Equal(
            "CASE_DEADLINE_PASSED",
            Errors.CodeOf(() =>
            {
                var delivered = Delivered();
                delivered.OpenDispute(Client, Reason, "Late", delivered.AcceptanceDeadline!.Value);
            })
        );

    [Fact]
    public void Only_the_client_disputes() =>
        Assert.Equal(
            "REVIEW_CASE_NOT_FOUND",
            Errors.CodeOf(() => Delivered().OpenDispute(ExpertUser, Reason, "Mine", Now))
        );

    [Fact]
    public void An_accepted_case_cannot_be_disputed()
    {
        var reviewCase = Delivered();
        reviewCase.Confirm(Client, Now.AddHours(1));

        Assert.Equal(
            "CASE_STATUS_INVALID",
            Errors.CodeOf(() => reviewCase.OpenDispute(Client, Reason, "Again", Now.AddHours(2)))
        );
    }

    [Theory]
    [InlineData("NOT_A_REASON", "Missing part", "DISPUTE_REASON_INVALID")]
    // Lateness is refunded by the late rule, so it is no reason to dispute
    [InlineData("SLA_BREACH", "Delivered late", "DISPUTE_REASON_INVALID")]
    [InlineData(null, "Missing part", "DISPUTE_REASON_INVALID")]
    [InlineData(Reason, "  ", "TEXT_REQUIRED")]
    public void A_dispute_needs_a_known_reason_and_a_description(
        string? reason,
        string description,
        string code
    ) =>
        Assert.Equal(
            code,
            Errors.CodeOf(() => Delivered().OpenDispute(Client, reason, description, Now))
        );

    [Fact]
    public void The_expert_explains_once()
    {
        var (reviewCase, dispute) = Disputed();

        reviewCase.AddExpertStatement(dispute, Expert, "VAT was out of scope", Now.AddHours(2));

        Assert.Equal("VAT was out of scope", dispute.ExpertStatement);
        Assert.Equal(
            "DISPUTE_STATEMENT_EXISTS",
            Errors.CodeOf(() =>
                reviewCase.AddExpertStatement(dispute, Expert, "Again", Now.AddHours(3))
            )
        );
    }

    [Fact]
    public void Another_expert_cannot_explain()
    {
        var (reviewCase, dispute) = Disputed();

        Assert.Equal(
            "REVIEW_CASE_NOT_FOUND",
            Errors.CodeOf(() =>
                reviewCase.AddExpertStatement(dispute, Guid.NewGuid(), "Not mine", Now)
            )
        );
    }

    private const string ExtendReason = "Waiting for the client's VAT invoices";
    private static readonly byte[] Pdf = [.. "%PDF-1.7 test"u8];

    [Fact]
    public void The_client_adds_evidence_only_until_the_statement_deadline()
    {
        var (reviewCase, dispute) = Disputed();
        var due = dispute.StatementDueBy;

        reviewCase.AddAttachment(Client, "before.pdf", Pdf, [], due.AddMinutes(-1), dispute);

        Assert.Equal(
            "DISPUTE_EVIDENCE_CLOSED",
            Errors.CodeOf(() => reviewCase.AddAttachment(Client, "x.pdf", Pdf, [], due, dispute))
        );
    }

    [Fact]
    public void The_expert_answers_a_dispute_in_writing_not_with_files()
    {
        var (reviewCase, dispute) = Disputed();

        Assert.Equal(
            "ATTACHMENTS_CLOSED",
            Errors.CodeOf(() =>
                reviewCase.AddAttachment(ExpertUser, "x.pdf", Pdf, [], dispute.OpenedAt, dispute)
            )
        );
    }

    [Fact]
    public void An_extension_does_not_reopen_evidence_the_expert_could_no_longer_answer()
    {
        var (reviewCase, dispute) = Disputed();
        dispute.Extend(Admin, ExtendReason, dispute.StatementDueBy);

        Assert.Equal(
            "DISPUTE_EVIDENCE_CLOSED",
            Errors.CodeOf(() =>
                reviewCase.AddAttachment(
                    Client,
                    "late.pdf",
                    Pdf,
                    [],
                    dispute.StatementDueBy,
                    dispute
                )
            )
        );
    }

    [Fact]
    public void The_admin_extends_the_decision_window_once()
    {
        var (_, dispute) = Disputed();
        var due = dispute.DecideBy;

        dispute.Extend(Admin, "  " + ExtendReason + "  ", Now.AddHours(3));

        // Thursday plus 2 working days skips the weekend: Monday
        Assert.Equal(due.AddDays(4), dispute.DecideBy);
        Assert.Equal(Admin, dispute.ExtendedBy);
        Assert.Equal(Now.AddHours(3), dispute.ExtendedAt);
        Assert.Equal(ExtendReason, dispute.ExtensionReason);
        Assert.Equal(
            "DISPUTE_ALREADY_EXTENDED",
            Errors.CodeOf(() => dispute.Extend(Admin, ExtendReason, Now.AddHours(4)))
        );
    }

    [Theory]
    [InlineData(null)]
    [InlineData("Need time")]
    public void An_extension_needs_a_reason_of_ten_characters(string? reason)
    {
        var (_, dispute) = Disputed();

        Assert.Equal(
            "DISPUTE_EXTENSION_REASON_REQUIRED",
            Errors.CodeOf(() => dispute.Extend(Admin, reason, Now))
        );
        Assert.False(dispute.Extended);
    }

    [Fact]
    public void A_dispute_past_its_deadline_can_still_be_extended()
    {
        var (_, dispute) = Disputed();
        var due = dispute.DecideBy;

        dispute.Extend(Admin, ExtendReason, due.AddDays(1));

        Assert.True(dispute.DecideBy > due);
        Assert.Null(dispute.OverdueAlertedAt);
    }

    // Contract 1.4: upheld, the client gets 50% and the rest splits as booked (20% platform); rejected: all as booked
    [Theory]
    [InlineData(50, 500_000, 100_000, 400_000)]
    [InlineData(0, 0, 200_000, 800_000)]
    public void An_upheld_dispute_refunds_half_and_the_rest_splits_as_booked(
        short pct,
        long refund,
        long platform,
        long expert
    )
    {
        var (reviewCase, dispute) = Disputed(Ordinary);
        reviewCase.AddExpertStatement(dispute, Expert, "VAT was out of scope", Now.AddHours(2));

        var history = reviewCase.ResolveDispute(
            dispute,
            Admin,
            pct,
            "Partly delivered",
            Now.AddHours(5)
        );

        Assert.Equal(ReviewCaseStatus.Resolved, reviewCase.Status);
        Assert.Equal(Admin, history.ActorUserId);
        Assert.Equal(ReviewDispute.Resolved, dispute.Status);
        Assert.Equal(pct, dispute.RefundPct);
        Assert.Equal(new ReviewSettlement(refund, platform, expert), reviewCase.Settle());
        // Only an upheld dispute counts against the expert (2 points); a rejected one does not
        Assert.Equal(
            pct > 0 ? ReviewCase.DisputeUpheldViolation : null,
            reviewCase.ViolationOf(history)
        );
    }

    [Fact]
    public void A_case_booked_on_contract_1_3_leaves_the_rest_of_an_upheld_dispute_to_the_platform()
    {
        var (reviewCase, dispute) = Disputed(Ordinary);
        typeof(ReviewCase)
            .GetProperty(nameof(ReviewCase.AgreedContractVersion))!
            .SetValue(reviewCase, "1.3.2");
        reviewCase.AddExpertStatement(dispute, Expert, "VAT was out of scope", Now.AddHours(2));

        reviewCase.ResolveDispute(
            dispute,
            Admin,
            ReviewCase.DisputeUpheldRefundPct,
            "Partly delivered",
            Now.AddHours(5)
        );

        // Half back to the client; the platform keeps the other half, the expert gets nothing
        Assert.Equal(new ReviewSettlement(500_000, 500_000, 0), reviewCase.Settle());
    }

    [Fact]
    public void An_upheld_serious_breach_refunds_the_whole_fee()
    {
        var reviewCase = Delivered();
        var (dispute, _) = reviewCase.OpenDispute(
            Client,
            ReviewDispute.SeriousBreach,
            "The expert asked me to pay outside",
            Now.AddHours(1)
        );
        reviewCase.AddExpertStatement(dispute, Expert, "I did not", Now.AddHours(2));

        reviewCase.ResolveDispute(
            dispute,
            Admin,
            ReviewCase.DisputeUpheldRefundPct,
            "Proven by the chat",
            Now.AddHours(5)
        );

        Assert.Equal((short)100, dispute.RefundPct);
        Assert.Equal(new ReviewSettlement(reviewCase.Fee, 0, 0), reviewCase.Settle());
    }

    // The amounts the admin sees before deciding are the ones the decision then pays
    [Theory]
    [InlineData(Ordinary, "1.4", 50)]
    [InlineData(Ordinary, "1.4", 0)]
    [InlineData(Ordinary, "1.3.2", 50)]
    [InlineData(ReviewDispute.SeriousBreach, "1.4", 50)]
    public void The_admin_preview_matches_the_settled_split(
        string reason,
        string version,
        short pct
    )
    {
        var (reviewCase, dispute) = Disputed(reason);
        typeof(ReviewCase)
            .GetProperty(nameof(ReviewCase.AgreedContractVersion))!
            .SetValue(reviewCase, version);
        reviewCase.AddExpertStatement(dispute, Expert, "VAT was out of scope", Now.AddHours(2));

        var preview = reviewCase.DisputeSplit(dispute, pct);
        reviewCase.ResolveDispute(dispute, Admin, pct, "Decided on the evidence", Now.AddHours(5));

        Assert.Equal(reviewCase.Settle(), preview);
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(40)]
    [InlineData(100)]
    public void A_refund_other_than_0_or_50_is_rejected(short pct)
    {
        var (reviewCase, dispute) = Disputed();

        Assert.Equal(
            "DISPUTE_REFUND_INVALID",
            Errors.CodeOf(() => reviewCase.ResolveDispute(dispute, Admin, pct, "Why", Now))
        );
    }

    [Fact]
    public void A_decision_needs_a_reason()
    {
        var (reviewCase, dispute) = Disputed();

        Assert.Equal(
            "TEXT_REQUIRED",
            Errors.CodeOf(() => reviewCase.ResolveDispute(dispute, Admin, 50, " ", Now))
        );
    }

    [Fact]
    public void Withdrawing_accepts_the_delivery_and_settles_as_usual()
    {
        var (reviewCase, dispute) = Disputed();

        reviewCase.WithdrawDispute(dispute, Client, Now.AddHours(2));

        Assert.Equal(ReviewCaseStatus.Completed, reviewCase.Status);
        Assert.Equal(ReviewDispute.Withdrawn, dispute.Status);
        Assert.Equal(new ReviewSettlement(0, 200_000, 800_000), reviewCase.Settle());
    }

    // Fee 1,000,000, 20% platform fee, late rule 24h / 30%: delivered 10h late, so accepting refunds 300,000
    [Theory]
    [InlineData(0, 300_000, 0, 700_000)]
    [InlineData(50, 500_000, 100_000, 400_000)]
    public void A_decision_on_a_late_delivery_keeps_the_larger_refund(
        short pct,
        long refund,
        long platform,
        long expert
    )
    {
        var (reviewCase, dispute) = DisputedLate(lateHours: 10);
        reviewCase.AddExpertStatement(
            dispute,
            Expert,
            "Delivered all parts",
            LateDelivery(10).AddHours(1)
        );

        reviewCase.ResolveDispute(
            dispute,
            Admin,
            pct,
            "Partly delivered",
            LateDelivery(10).AddHours(2)
        );

        Assert.Equal(new ReviewSettlement(refund, platform, expert), reviewCase.Settle());
    }

    [Fact]
    public void A_decision_cannot_pay_an_expert_whose_lateness_refunded_everything()
    {
        // 30h late is past the 24h penalty window: the client already gets the whole fee back
        var (reviewCase, dispute) = DisputedLate(lateHours: 30);
        reviewCase.AddExpertStatement(
            dispute,
            Expert,
            "Delivered all parts",
            LateDelivery(30).AddHours(1)
        );

        reviewCase.ResolveDispute(
            dispute,
            Admin,
            0,
            "Content was fine",
            LateDelivery(30).AddHours(2)
        );

        Assert.Equal(new ReviewSettlement(1_000_000, 0, 0), reviewCase.Settle());
    }

    [Fact]
    public void Withdrawing_a_dispute_on_a_late_delivery_keeps_the_late_refund()
    {
        var (reviewCase, dispute) = DisputedLate(lateHours: 10);

        reviewCase.WithdrawDispute(dispute, Client, LateDelivery(10).AddHours(2));

        Assert.Equal(new ReviewSettlement(300_000, 0, 700_000), reviewCase.Settle());
    }

    // Accepted at Now - 1h (a Tuesday): due one working day later, Now + 23h
    private static DateTimeOffset LateDelivery(int lateHours) => Now.AddHours(23 + lateHours);

    private static (ReviewCase Case, ReviewDispute Dispute) DisputedLate(int lateHours)
    {
        var reviewCase = ReviewCase
            .Request(
                Client,
                "client@caps.test",
                Guid.NewGuid(),
                Guid.NewGuid(),
                Offers.Sample(Expert, ExpertUser),
                "Check my CIT return",
                null,
                ReviewCase.ContractVersion,
                Now.AddHours(-2)
            )
            .Case;
        reviewCase.ConfirmPayment(Now.AddHours(-2));
        reviewCase.Accept(Expert, ExpertUser, Now.AddHours(-1));
        var delivered = LateDelivery(lateHours);
        reviewCase.Deliver(
            Expert,
            ExpertUser,
            ReviewCase.Verified,
            "All good",
            null,
            ["Article 9, CIT Law"],
            true,
            delivered
        );
        FixUsed(reviewCase, delivered);
        var (dispute, _) = reviewCase.OpenDispute(
            Client,
            Ordinary,
            "The VAT part is missing",
            delivered.AddHours(1)
        );
        return (reviewCase, dispute);
    }

    [Fact]
    public void A_closed_dispute_cannot_be_decided()
    {
        var (reviewCase, dispute) = Disputed();
        reviewCase.WithdrawDispute(dispute, Client, Now.AddHours(2));

        Assert.Equal(
            "CASE_STATUS_INVALID",
            Errors.CodeOf(() => reviewCase.ResolveDispute(dispute, Admin, 50, "Late", Now))
        );
        Assert.Equal(
            "CASE_STATUS_INVALID",
            Errors.CodeOf(() => dispute.Extend(Admin, ExtendReason, Now))
        );
    }

    [Fact]
    public void A_disputed_case_still_blocks_a_new_booking_of_the_version() =>
        Assert.Contains(ReviewCaseStatus.Disputed, ReviewCase.OpenStatuses);

    // Statement window (2026-11-22): the expert has 1 working day from the opening to explain; the admin waits for
    // it unless it comes earlier. Disputed() opens on Tuesday at Now + 1h, so the window ends Wednesday at Now + 25h.
    [Fact]
    public void The_expert_has_one_working_day_to_explain()
    {
        var (_, dispute) = Disputed();

        Assert.Equal(Now.AddHours(25), dispute.StatementDueBy);
    }

    [Fact]
    public void The_admin_waits_for_the_statement_window_without_a_statement()
    {
        var (reviewCase, dispute) = Disputed();

        Assert.Equal(
            "DISPUTE_AWAITING_STATEMENT",
            Errors.CodeOf(() =>
                reviewCase.ResolveDispute(dispute, Admin, 50, "Upheld", Now.AddHours(24))
            )
        );
        Assert.Equal(ReviewCaseStatus.Disputed, reviewCase.Status);
    }

    [Fact]
    public void Without_a_statement_the_admin_decides_once_the_window_ends()
    {
        var (reviewCase, dispute) = Disputed();

        reviewCase.ResolveDispute(
            dispute,
            Admin,
            50,
            "No answer from the expert",
            Now.AddHours(25)
        );

        Assert.Equal(ReviewCaseStatus.Resolved, reviewCase.Status);
        Assert.Null(dispute.ExpertStatement);
    }

    [Fact]
    public void A_statement_lets_the_admin_decide_at_once()
    {
        var (reviewCase, dispute) = Disputed();
        reviewCase.AddExpertStatement(dispute, Expert, "VAT was out of scope", Now.AddHours(2));

        reviewCase.ResolveDispute(dispute, Admin, 0, "Out of scope", Now.AddHours(3));

        Assert.Equal(ReviewCaseStatus.Resolved, reviewCase.Status);
    }

    [Fact]
    public void A_statement_after_the_window_is_refused()
    {
        var (reviewCase, dispute) = Disputed();

        Assert.Equal(
            "DISPUTE_STATEMENT_CLOSED",
            Errors.CodeOf(() =>
                reviewCase.AddExpertStatement(dispute, Expert, "Too late", Now.AddHours(25))
            )
        );
        Assert.Null(dispute.ExpertStatement);
    }
}
