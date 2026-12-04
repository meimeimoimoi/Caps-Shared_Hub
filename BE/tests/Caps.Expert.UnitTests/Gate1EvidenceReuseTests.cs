using Caps.Common.Domain;
using Caps.Expert.Domain.Applications;
using Caps.Expert.Domain.Qualifications;

namespace Caps.Expert.UnitTests;

public sealed class Gate1EvidenceReuseTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 3, 8, 0, 0, TimeSpan.Zero);
    private static readonly Guid Applicant = Guid.NewGuid();

    private static ExpertApplication Eligible()
    {
        var application = ExpertApplication.Open(Guid.NewGuid(), null, Applicant, Now).Application;
        application.Submit(Applicant, Now);
        var passed = EligibilityCriteria
            .Codes.Select(code => new CriterionResult(code, EligibilityCriteria.Pass, null))
            .ToArray();
        application.DecideEligibility(
            Guid.NewGuid(),
            Applicant,
            6,
            passed,
            null,
            new(5, TimeSpan.FromDays(30)),
            Now
        );
        return application;
    }

    private static ExpertServiceQualification Preparing(ExpertApplication application) =>
        ExpertServiceQualification
            .Register(application, "HUMAN_VERIFICATION", null, Applicant, Now)
            .Qualification;

    private static ExpertEvidence Gate1File(ExpertApplication application) =>
        ExpertEvidence.CreateFromUrl(
            application,
            Applicant,
            "CV",
            "https://example.com/cv.pdf",
            Now
        );

    [Fact]
    public void Gate1_file_can_be_tied_and_untied_while_preparing()
    {
        var application = Eligible();
        var qualification = Preparing(application);
        var cv = Gate1File(application);

        qualification.EnsureCanTie(cv, [], ["C1"]);
        qualification.EnsureCanTie(cv, ["C1"], []);
    }

    [Fact]
    public void Gate1_file_keeps_its_competencies_after_submission()
    {
        var application = Eligible();
        var qualification = Preparing(application);
        var cv = Gate1File(application);
        qualification.Submit(Applicant, 1, Now);

        Assert.Throws<AppException>(() => qualification.EnsureCanTie(cv, ["C1"], []));
    }

    [Fact]
    public void File_of_another_application_cannot_be_tied()
    {
        var qualification = Preparing(Eligible());
        var foreign = Gate1File(Eligible());

        Assert.Throws<AppException>(() => qualification.EnsureCanTie(foreign, [], ["C1"]));
    }
}
