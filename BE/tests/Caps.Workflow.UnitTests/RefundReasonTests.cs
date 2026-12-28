using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.UnitTests;

/// <summary>Every way a paid case ends names the rule behind its split on the settlement statement.</summary>
public sealed class RefundReasonTests
{
    // Tuesday; deadlines count working days without holidays
    private static readonly DateTimeOffset Now = new(2026, 10, 20, 8, 0, 0, TimeSpan.Zero);
    private static readonly Guid Expert = Guid.NewGuid();
    private static readonly Guid ExpertUser = Guid.NewGuid();
    private static readonly Guid Client = Guid.NewGuid();

    // Offers.Sample: late window 24 working hours, auto-cancel at 72
    private static ReviewCase Paid()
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
        return reviewCase;
    }

    private static ReviewCase Accepted()
    {
        var reviewCase = Paid();
        reviewCase.Accept(Expert, ExpertUser, Now.AddHours(-1));
        return reviewCase;
    }

    private static ReviewCase DeliveredAt(DateTimeOffset at)
    {
        var reviewCase = Accepted();
        reviewCase.Deliver(
            Expert,
            ExpertUser,
            ReviewCase.Verified,
            "Done",
            null,
            ["Art. 9"],
            true,
            at
        );
        return reviewCase;
    }

    [Fact]
    public void An_on_time_accepted_case_has_no_reason()
    {
        var reviewCase = DeliveredAt(Now);
        reviewCase.Confirm(Client, Now.AddHours(1));

        Assert.Null(reviewCase.RefundReason());
    }

    [Fact]
    public void Cases_the_expert_never_took_name_who_ended_them()
    {
        var withdrawn = Paid();
        withdrawn.Withdraw(Client, Now);
        var declined = Paid();
        declined.Decline(Expert, ExpertUser, "Busy this week", Now);
        var timedOut = Paid();
        timedOut.ExpireIfOverdue(Now.AddDays(10));
        var full = Paid();
        full.CloseUnanswered(ReviewCase.ExpertFull, Now);
        var suspended = Paid();
        suspended.CloseUnanswered(ReviewCase.ServiceSuspended, Now);
        var gaveUp = Accepted();
        gaveUp.WithdrawAccepted(Expert, ExpertUser, "Fell ill", Now);

        Assert.Equal("CLIENT_WITHDREW", withdrawn.RefundReason());
        Assert.Equal("EXPERT_DECLINED", declined.RefundReason());
        Assert.Equal("EXPERT_TIMEOUT", timedOut.RefundReason());
        Assert.Equal("EXPERT_FULL", full.RefundReason());
        Assert.Equal("SERVICE_SUSPENDED", suspended.RefundReason());
        Assert.Equal("EXPERT_WITHDREW", gaveUp.RefundReason());
    }

    [Fact]
    public void Late_deliveries_say_whether_the_penalty_or_the_full_refund_applied()
    {
        var due = Accepted().DeliveryDeadline!.Value;
        var late = DeliveredAt(due.AddHours(1));
        late.Confirm(Client, due.AddHours(2));
        var veryLate = DeliveredAt(due.AddHours(30));
        veryLate.Confirm(Client, due.AddHours(31));

        Assert.Equal("LATE_DELIVERY", late.RefundReason());
        Assert.Equal("LATE_FULL_REFUND", veryLate.RefundReason());
    }

    [Fact]
    public void No_delivery_a_silent_client_and_an_upheld_dispute_have_their_own_reasons()
    {
        var undelivered = Accepted();
        undelivered.ExpireIfOverdue(Now.AddDays(10));
        var silent = Accepted();
        var (question, _) = silent.RequestInformation(Expert, ExpertUser, "Send the invoices", Now);
        silent.TerminateForNoResponse(question, Now.AddDays(10));
        var disputed = DeliveredAt(Now);
        var (dispute, _) = disputed.OpenDispute(
            Client,
            ReviewDispute.SeriousBreach,
            "VAT missing",
            Now.AddHours(1)
        );
        disputed.AddExpertStatement(dispute, Expert, "Out of scope", Now.AddHours(2));
        disputed.ResolveDispute(
            dispute,
            Guid.NewGuid(),
            ReviewCase.DisputeUpheldRefundPct,
            "Partly done",
            Now.AddHours(5)
        );

        Assert.Equal("NO_DELIVERY", undelivered.RefundReason());
        Assert.Equal("CLIENT_NO_RESPONSE", silent.RefundReason());
        Assert.Equal("DISPUTE_UPHELD", disputed.RefundReason());
    }
}
