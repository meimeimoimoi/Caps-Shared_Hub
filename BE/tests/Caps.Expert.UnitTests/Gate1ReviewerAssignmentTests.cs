using Caps.Expert.Domain.Applications;
using Caps.Expert.Domain.Qualifications;
using Caps.Expert.Domain.Reviews;

namespace Caps.Expert.UnitTests;

public sealed class Gate1ReviewerAssignmentTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 3, 8, 0, 0, TimeSpan.Zero);
    private static readonly TimeSpan Hold = TimeSpan.FromHours(48);
    private static readonly Guid Applicant = Guid.NewGuid();
    private static readonly Guid Gate1Reviewer = Guid.NewGuid();

    private static ExpertServiceQualification Submitted()
    {
        var application = ExpertApplication.Open(Guid.NewGuid(), null, Applicant, Now).Application;
        application.Submit(Applicant, Now);
        var passed = EligibilityCriteria
            .Codes.Select(code => new CriterionResult(code, EligibilityCriteria.Pass, null))
            .ToArray();
        application.DecideEligibility(
            Gate1Reviewer,
            Applicant,
            6,
            passed,
            null,
            new(5, TimeSpan.FromDays(30)),
            Now
        );
        var qualification = ExpertServiceQualification
            .Register(application, "HUMAN_VERIFICATION", null, Applicant, Now)
            .Qualification;
        qualification.Submit(Applicant, 1, Now);
        return qualification;
    }

    [Fact]
    public void Submitted_review_goes_to_the_gate1_reviewer()
    {
        var qualification = Submitted();

        var assigned = qualification.AssignToGate1Reviewer(Gate1Reviewer, Applicant, Now);

        Assert.NotNull(assigned);
        Assert.Equal(ReviewClaimAction.Assign, assigned.Action);
        Assert.Equal(Gate1Reviewer, qualification.ClaimHolder(Now, Hold));
    }

    [Fact]
    public void Assignment_returns_to_the_shared_queue_after_the_hold()
    {
        var qualification = Submitted();
        qualification.AssignToGate1Reviewer(Gate1Reviewer, Applicant, Now);

        Assert.Null(qualification.ClaimHolder(Now + Hold + TimeSpan.FromMinutes(1), Hold));
        var other = Guid.NewGuid();
        Assert.NotNull(
            qualification.Claim(other, Applicant, Now + Hold + TimeSpan.FromMinutes(1), Hold)
        );
    }

    [Fact]
    public void Unknown_gate1_reviewer_leaves_the_review_in_the_shared_queue()
    {
        var qualification = Submitted();

        Assert.Null(qualification.AssignToGate1Reviewer(null, Applicant, Now));
        Assert.Null(qualification.ClaimHolder(Now, Hold));
    }
}
