using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.UnitTests;

public sealed class ReturnReviewTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 17, 8, 0, 0, TimeSpan.Zero);
    private static readonly Guid ExpertProfile = Guid.NewGuid();
    private static readonly Guid Expert = Guid.NewGuid();
    private static readonly Guid Client = Guid.NewGuid();

    [Fact]
    public void A_case_handed_back_within_two_hours_is_refunded_without_a_violation()
    {
        var reviewCase = Accepted();

        var history = reviewCase.ReturnAccepted(
            ExpertProfile,
            Expert,
            "WRONG_DOCUMENT_TYPE",
            "Booked as an explanation letter, the file is a 03/TNDN return",
            Now.AddHours(2)
        );

        Assert.Equal(ReviewCaseStatus.ExpertDeclined, reviewCase.Status);
        Assert.Equal(ReviewCase.ExpertReturned, history.Note);
        Assert.Null(reviewCase.ViolationOf(history));
        Assert.True(reviewCase.WasReturned);
        Assert.Equal("EXPERT_RETURNED", reviewCase.RefundReason());
        Assert.Equal(new ReviewSettlement(1_000_000, 0, 0), reviewCase.Outcome());
        Assert.Contains(
            "lần này: tài liệu khác loại hoặc khác kỳ tính thuế khách đã đặt: Booked as",
            reviewCase.ReportReturns(4, Now).Reason,
            StringComparison.OrdinalIgnoreCase
        );
    }

    [Fact]
    public void After_two_hours_the_expert_can_only_withdraw() =>
        Assert.Equal(
            "RETURN_WINDOW_CLOSED",
            Errors.CodeOf(() =>
                Accepted()
                    .ReturnAccepted(
                        ExpertProfile,
                        Expert,
                        "WRONG_DOCUMENT_TYPE",
                        "Wrong type",
                        Now.AddHours(2).AddMinutes(1)
                    )
            )
        );

    [Fact]
    public void The_reason_must_be_listed_and_explained()
    {
        Assert.Equal(
            "RETURN_REASON_INVALID",
            Errors.CodeOf(() =>
                Accepted().ReturnAccepted(ExpertProfile, Expert, "TOO_BUSY", "Busy", Now)
            )
        );
        Assert.Equal(
            "TEXT_REQUIRED",
            Errors.CodeOf(() =>
                Accepted().ReturnAccepted(ExpertProfile, Expert, "FILES_UNREADABLE", " ", Now)
            )
        );
    }

    [Fact]
    public void A_withdrawn_case_is_not_a_return()
    {
        var reviewCase = Accepted();
        reviewCase.WithdrawAccepted(ExpertProfile, Expert, "WRONG_DOCUMENT_TYPE", Now);

        Assert.False(reviewCase.WasReturned);
        Assert.Equal("EXPERT_WITHDREW", reviewCase.RefundReason());
    }

    [Fact]
    public void The_expert_sees_no_file_before_signing()
    {
        var reviewCase = Paid();

        Assert.True(reviewCase.FilesLockedFor(Expert));
        Assert.False(reviewCase.FilesLockedFor(Client));
        Assert.Equal(
            "ATTACHMENT_NOT_FOUND",
            Errors.CodeOf(() => reviewCase.EnsureFilesOpenableBy(Expert, Now))
        );

        reviewCase.SignAsExpert(Expert, ReviewCase.ContractVersion);
        reviewCase.Accept(ExpertProfile, Expert, Now);
        reviewCase.EnsureFilesOpenableBy(Expert, Now);
        Assert.Equal(ReviewCase.ContractVersion, reviewCase.ExpertContractVersion);
    }

    // The expert who turns a request down, lets it lapse or sees it withdrawn never signed anything
    [Fact]
    public void An_expert_who_never_accepted_never_reads_the_files()
    {
        var declined = Paid();
        declined.Decline(ExpertProfile, Expert, "Too busy", Now);
        var lapsed = Paid();
        lapsed.ExpireIfOverdue(Now.AddDays(10));
        var withdrawn = Paid();
        withdrawn.Withdraw(Client, Now);

        foreach (var closed in new[] { declined, lapsed, withdrawn })
        {
            Assert.False(closed.MayOpenFiles(Expert, closed.UpdatedAt), closed.Status);
            Assert.True(closed.MayOpenFiles(Client, closed.UpdatedAt));
        }
    }

    // A conflict of interest is a reason to stop reading the client's files at once, not a week later
    [Fact]
    public void Handing_the_case_back_ends_the_file_access()
    {
        var returned = Accepted();
        returned.ReturnAccepted(ExpertProfile, Expert, "CONFLICT_OF_INTEREST", "Rival", Now);
        var withdrawn = Accepted();
        withdrawn.WithdrawAccepted(ExpertProfile, Expert, "Ill", Now);

        Assert.False(returned.MayOpenFiles(Expert, Now));
        Assert.False(withdrawn.MayOpenFiles(Expert, Now));
    }

    private static ReviewCase Paid()
    {
        var reviewCase = ReviewCase
            .Request(
                Client,
                "client@caps.test",
                Guid.NewGuid(),
                Guid.NewGuid(),
                Offers.Sample(ExpertProfile, Expert),
                "Check my CIT return",
                null,
                ReviewCase.ContractVersion,
                Now.AddHours(-3)
            )
            .Case;
        reviewCase.ConfirmPayment(Now.AddHours(-3));
        return reviewCase;
    }

    private static ReviewCase Accepted()
    {
        var reviewCase = Paid();
        reviewCase.Accept(ExpertProfile, Expert, Now);
        return reviewCase;
    }
}
