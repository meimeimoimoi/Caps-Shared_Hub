using Caps.Common.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.UnitTests;

public sealed class ExpertReportTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 29, 8, 0, 0, TimeSpan.Zero);
    private static readonly Guid Expert = Guid.NewGuid();
    private static readonly Guid ExpertUser = Guid.NewGuid();
    private static readonly Guid Client = Guid.NewGuid();
    private static readonly Guid Staff = Guid.NewGuid();
    private const string Reason = "The expert asked me to pay outside the platform.";

    private static ReviewCase Case()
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
                Now.AddMinutes(-10)
            )
            .Case;
        reviewCase.ConfirmPayment(Now.AddMinutes(-5));
        return reviewCase;
    }

    [Fact]
    public void The_client_reports_the_expert_of_their_case()
    {
        var reviewCase = Case();

        var report = reviewCase.ReportExpert(Client, $"  {Reason}  ", Now);

        Assert.Equal(reviewCase.Id, report.ReviewCaseId);
        Assert.Equal(ExpertUser, report.ExpertUserId);
        Assert.Equal(Client, report.ReporterUserId);
        Assert.Equal(Reason, report.Reason);
        Assert.True(report.IsOpen);
    }

    [Fact]
    public void Anyone_but_the_client_is_told_the_case_does_not_exist()
    {
        var error = Assert.Throws<AppException>(() => Case().ReportExpert(ExpertUser, Reason, Now));

        Assert.Equal("REVIEW_CASE_NOT_FOUND", error.Code);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("too short")]
    public void A_report_needs_a_real_reason(string? reason)
    {
        var error = Assert.Throws<AppException>(() => Case().ReportExpert(Client, reason, Now));

        Assert.Equal("REPORT_REASON_INVALID", error.Code);
    }

    [Fact]
    public void Staff_close_a_report_once_with_what_they_did()
    {
        var report = Case().ReportExpert(Client, Reason, Now);

        Assert.Equal(
            "REPORT_REASON_INVALID",
            Assert.Throws<AppException>(() => report.Close(Staff, "ok", Now)).Code
        );
        report.Close(Staff, "Held the payout, account locked", Now.AddHours(1));

        Assert.False(report.IsOpen);
        Assert.Equal(Staff, report.ClosedBy);
        Assert.Equal("Held the payout, account locked", report.Outcome);
        Assert.Equal(
            "EXPERT_REPORT_CLOSED",
            Assert.Throws<AppException>(() => report.Close(Staff, "Closed it again", Now)).Code
        );
    }
}
