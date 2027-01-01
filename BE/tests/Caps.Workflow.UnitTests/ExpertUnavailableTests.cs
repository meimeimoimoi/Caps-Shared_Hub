using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.UnitTests;

/// <summary>A running case whose expert can no longer work on it: a locked account or a field taken back.</summary>
public sealed class ExpertUnavailableTests
{
    // A Tuesday
    private static readonly DateTimeOffset Now = new(2026, 12, 15, 2, 0, 0, TimeSpan.Zero);
    private static readonly Guid Profile = Guid.NewGuid();
    private static readonly Guid Expert = Guid.NewGuid();
    private static readonly Guid Client = Guid.NewGuid();
    private static readonly Guid Admin = Guid.NewGuid();

    private static ReviewCase Paid()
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
        return reviewCase;
    }

    private static ReviewCase Accepted()
    {
        var reviewCase = Paid();
        reviewCase.Accept(Profile, Expert, Now);
        return reviewCase;
    }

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

    // 2026-12-29: the lock closes every open case of the expert with a full refund, delivered or not
    [Fact]
    public void A_locked_expert_leaves_every_open_case_refunded_in_full()
    {
        foreach (var open in new[] { Paid(), Accepted(), Delivered() })
        {
            var closed = open.CloseForLockedExpert(Admin, null, Now);

            Assert.Equal(ReviewCaseStatus.ExpertDeclined, open.Status);
            Assert.Equal(new ReviewSettlement(open.Fee, 0, 0), open.Outcome());
            // The lock is the sanction; the case adds no points
            Assert.Null(open.ViolationOf(closed));
            Assert.Equal(ReviewCase.ExpertLocked, open.RefundReason());
        }

        // An open dispute ends with the full refund too
        var disputed = Delivered();
        var (dispute, _) = disputed.OpenDispute(
            Client,
            ReviewDispute.SeriousBreach,
            "Invented citations",
            Now
        );
        disputed.CloseForLockedExpert(Admin, dispute, Now);
        Assert.Equal(ReviewDispute.Resolved, dispute.Status);
        Assert.Equal((short)100, dispute.RefundPct);

        // An unpaid booking just ends; a finished case is left alone
        var unpaid = ReviewCase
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
        unpaid.CancelUnpaid(ReviewCase.ExpertLocked, Now);
        Assert.Equal(ReviewCaseStatus.CancelledUnpaid, unpaid.Status);
        Assert.Equal(
            "CASE_STATUS_INVALID",
            Errors.CodeOf(() => unpaid.CloseForLockedExpert(Admin, null, Now))
        );
    }

    // A system close kept while billing was down stands: the expert cannot accept the request after all
    [Fact]
    public void A_request_closed_by_the_system_cannot_be_accepted()
    {
        var waiting = Paid();
        waiting.KeepCloseReason(ReviewCase.ExpertFull);
        Assert.Equal(
            "CASE_STATUS_INVALID",
            Errors.CodeOf(() => waiting.Accept(Profile, Expert, Now))
        );
    }

    // 2026-12-22: an admin took back the field the case needs; only the client may stop, and only before delivery
    [Fact]
    public void A_revoked_field_lets_the_client_stop_a_running_case_with_a_full_refund()
    {
        Assert.Null(Delivered().RecordFieldRevoked(Now));
        var running = Accepted();
        var step = running.RecordFieldRevoked(Now)!;
        Assert.Equal(ReviewCase.FieldRevoked, step.ToStatus);
        Assert.Equal(ReviewCaseStatus.InReview, running.Status);
        Assert.Equal(
            "REVIEW_CASE_NOT_FOUND",
            Errors.CodeOf(() => running.StopForRevokedField(running.ExpertUserId, Now))
        );

        var stopped = running.StopForRevokedField(Client, Now);

        Assert.Equal(ReviewCaseStatus.ExpertDeclined, running.Status);
        Assert.Equal(new ReviewSettlement(running.Fee, 0, 0), running.Outcome());
        Assert.Equal(ReviewCase.FieldRevoked, running.RefundReason());
        Assert.Null(running.ViolationOf(stopped));
        Assert.Equal(
            "CASE_STATUS_INVALID",
            Errors.CodeOf(() => Delivered().StopForRevokedField(Client, Now))
        );
    }
}
