using Caps.Expert.Domain.Applications;
using static Caps.Expert.Domain.Applications.EvidenceRetention;

namespace Caps.Expert.UnitTests;

public sealed class EvidenceRetentionTests
{
    private static readonly DateTimeOffset Start = new(2026, 12, 1, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Configurable_periods_respect_hard_limits_and_other_uses()
    {
        var row = new Facts(Front, ExpertApplicationStatus.Draft, Start);
        Assert.Equal(Start.AddHours(24), Evaluate(row, Start, new(Identity: 48)).ReviewAt);
        Assert.Equal(Start.AddHours(1), Evaluate(row, Start, new(Identity: 1)).ReviewAt);
        var retired = row with { Type = ApplicationRules.CompetencyCode, PurposeEnded = Start };
        Assert.Equal(Start.AddDays(180), Evaluate(retired, Start).ReviewAt);
        Assert.Equal(Disposition.ReviewDue, Evaluate(retired, Start, new(Certificate: 0)).State);
        Assert.Equal(
            Disposition.InUse,
            Evaluate(retired with { OtherActiveUse = true }, Start, new(Certificate: 0)).State
        );
    }

    [Theory]
    [InlineData(Front)]
    [InlineData(Back)]
    [InlineData(Passport)]
    public void Identity_has_its_own_deadline_and_never_enters_normal_backups(string code)
    {
        var image = new Facts(
            code,
            ExpertApplicationStatus.Draft,
            Start,
            LastSave: Start.AddHours(22)
        );
        Assert.Equal(Disposition.ReviewDue, Evaluate(image, Start.AddHours(24)).State);
        var pending = image with
        {
            Submitted = Start.AddDays(1),
            Status = ExpertApplicationStatus.Submitted,
        };
        var review = Evaluate(pending, Start.AddDays(31));
        Assert.True(review.PendingWarning);
        Assert.True(review.ExcludeFromBackup);
        Assert.Equal(Disposition.InUse, review.State);
        var done = pending with
        {
            Status = ExpertApplicationStatus.Eligible,
            Decision = Start.AddDays(32),
        };
        Assert.Equal(Disposition.ReviewDue, Evaluate(done, Start.AddDays(32)).State);
        Assert.Equal(
            Disposition.Held,
            Evaluate(done with { Held = true }, Start.AddDays(80)).State
        );
        Assert.Equal(
            Disposition.InUse,
            Evaluate(
                done with
                {
                    Type = EligibilityCriteria.LegalEligibility,
                },
                Start.AddDays(80)
            ).State
        );
    }

    [Fact]
    public void Cv_retains_each_active_reference_and_requires_the_response_deadline()
    {
        var cv = new Facts(
            ApplicationRules.CvCode,
            ExpertApplicationStatus.Rejected,
            Start,
            Submitted: Start,
            Decision: Start.AddDays(5)
        );
        Assert.Equal(Disposition.NeedsClassification, Evaluate(cv, Start.AddDays(100)).State);
        cv = cv with { ResponseDeadline = Start.AddDays(10) };
        Assert.Equal(Disposition.InUse, Evaluate(cv, Start.AddDays(99)).State);
        Assert.Equal(Disposition.ReviewDue, Evaluate(cv, Start.AddDays(100)).State);
        Assert.Equal(
            Disposition.InUse,
            Evaluate(cv with { OtherActiveUse = true }, Start.AddDays(101)).State
        );
        Assert.Equal(
            Start.AddDays(32),
            Evaluate(cv with { Withdrawn = Start.AddDays(2) }, Start.AddDays(32)).ReviewAt
        );
    }
}
