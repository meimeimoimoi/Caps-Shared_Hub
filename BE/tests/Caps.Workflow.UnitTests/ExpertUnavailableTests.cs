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

    [Fact]
    public void Only_the_report_of_a_locked_expert_closes_a_running_case()
    {
        foreach (var running in new[] { Paid(), Accepted() })
        {
            var byClient = running.ReportExpert(
                Client,
                "He asks for cash outside the platform",
                Now
            );
            Assert.False(running.RefundableBy(byClient));
            Assert.Equal(
                "CASE_STATUS_INVALID",
                Errors.CodeOf(() => running.CloseForLockedExpert(byClient, Admin, Now))
            );

            var report = running.ReportLockedExpert(Admin, Now);
            var closed = running.CloseForLockedExpert(report, Admin, Now);

            Assert.Equal(ReviewCaseStatus.ExpertDeclined, running.Status);
            Assert.Equal(new ReviewSettlement(running.Fee, 0, 0), running.Outcome());
            // The lock is the sanction; the case adds no points
            Assert.Null(running.ViolationOf(closed));
        }

        // Once delivered the client has a result to accept or contest
        var delivered = Delivered();
        Assert.False(delivered.RefundableBy(delivered.ReportLockedExpert(Admin, Now)));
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
