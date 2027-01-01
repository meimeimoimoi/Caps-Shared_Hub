using Caps.Common.Domain;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Application.Features.Qualifications;
using Caps.Expert.Domain.Applications;
using Caps.Expert.Domain.Profiles;
using Caps.Expert.Domain.Qualifications;
using Caps.Expert.Domain.Reviews;

namespace Caps.Expert.UnitTests;

/// <summary>Flow 1 guards decided on 2026-12-26: name, phone, staff, booking, supplement deadline.</summary>
public sealed class Flow1GuardTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 26, 8, 0, 0, TimeSpan.Zero);

    [Theory]
    [InlineData("0901 234 567", "+84901234567")]
    [InlineData("+84 901.234.567", "+84901234567")]
    [InlineData("0084901234567", "+84901234567")]
    [InlineData("02838 123 456", "+842838123456")]
    [InlineData("  ", null)]
    public void Phones_are_stored_as_plus_84(string input, string? expected)
    {
        Assert.Equal(expected, ApplicationRules.NormalizePhone(input));
    }

    [Theory]
    [InlineData("0123456789")]
    [InlineData("+1 415 555 0100")]
    [InlineData("090123")]
    public void A_number_that_is_not_Vietnamese_is_refused(string input)
    {
        Assert.Equal("INVALID_PHONE", Errors.CodeOf(() => ApplicationRules.NormalizePhone(input)));
    }

    [Fact]
    public void A_new_profile_has_no_name_and_cannot_be_submitted_without_one()
    {
        var profile = ExpertProfile.Create(Guid.NewGuid(), null, Now);

        Assert.Null(profile.DisplayName);
        Assert.Equal("name", profile.MissingRequirements([], new SubmissionPolicy([], []))[0]);
    }

    [Fact]
    public void Staff_cannot_apply()
    {
        var staff = new Applicant(Guid.NewGuid(), "staff@caps.test", true) { IsStaff = true };

        Assert.Equal("STAFF_CANNOT_APPLY", Errors.CodeOf(staff.EnsureNotStaff));
    }

    [Theory]
    [InlineData(ExpertApplicationStatus.Draft, false)]
    [InlineData(ExpertApplicationStatus.Submitted, true)]
    [InlineData(ExpertApplicationStatus.NeedMoreInformation, true)]
    [InlineData(ExpertApplicationStatus.Eligible, false)]
    [InlineData(ExpertApplicationStatus.NotEligible, false)]
    public void Gate_1_under_way_keeps_the_account_from_booking(string status, bool kept)
    {
        Assert.Equal(kept, ExpertApplicationStatus.KeepsFromBooking(status));
    }

    [Fact]
    public void A_service_keeps_the_expert_from_booking_once_sent_for_review()
    {
        var applicant = Guid.NewGuid();
        var application = ExpertApplication.Open(Guid.NewGuid(), null, applicant, Now).Application;
        application.Submit(applicant, Now);
        var passed = EligibilityCriteria
            .Codes.Select(code => new CriterionResult(code, EligibilityCriteria.Pass, null))
            .ToArray();
        application.DecideEligibility(
            Guid.NewGuid(),
            applicant,
            6,
            passed,
            null,
            new(5, TimeSpan.FromDays(30)),
            Now
        );
        var service = ExpertServiceQualification
            .Register(application, "HUMAN_VERIFICATION", null, applicant, Now)
            .Qualification;

        Assert.False(service.KeepsFromBooking);
        service.Submit(applicant, 1, Now.AddHours(1));
        Assert.True(service.KeepsFromBooking);
    }

    [Fact]
    public void The_supplement_deadline_counts_from_the_latest_round()
    {
        var nmi = ExpertApplicationStatus.NeedMoreInformation;
        var history = new (string?, string, DateTimeOffset)[]
        {
            (null, ExpertApplicationStatus.Draft, Now.AddDays(-30)),
            (ExpertApplicationStatus.Submitted, nmi, Now.AddDays(-20)),
            (nmi, ExpertApplicationStatus.Submitted, Now.AddDays(-18)),
            (ExpertApplicationStatus.Submitted, nmi, Now.AddDays(-10)),
        };

        Assert.Equal(Now.AddDays(4), InformationRequestRules.SupplementDueAt(history, nmi, 14));
        Assert.Null(InformationRequestRules.SupplementDueAt(history[..1], nmi, 14));
    }

    [Fact]
    public void A_reviewer_may_conclude_only_once_the_supplement_deadline_passed()
    {
        var applicant = Guid.NewGuid();
        var reviewer = Guid.NewGuid();
        var policy = new EligibilityPolicy(5, TimeSpan.FromDays(30));
        var application = ExpertApplication.Open(Guid.NewGuid(), null, applicant, Now).Application;
        application.Submit(applicant, Now);
        CriterionResult[] Results(string ev02) =>
            EligibilityCriteria
                .Codes.Select(code => new CriterionResult(
                    code,
                    code == "EV-02" ? ev02 : EligibilityCriteria.Pass,
                    code == "EV-02" ? "Send the certificate" : null
                ))
                .ToArray();
        application.DecideEligibility(
            reviewer,
            applicant,
            6,
            Results(EligibilityCriteria.NeedMoreInformation),
            null,
            policy,
            Now
        );
        var due = Now.AddDays(14);

        Assert.Equal(
            "APPLICATION_NOT_IN_REVIEW",
            Errors.CodeOf(() =>
                application.DecideEligibility(
                    reviewer,
                    applicant,
                    6,
                    Results(EligibilityCriteria.Pass),
                    null,
                    policy,
                    due.AddMinutes(-1),
                    due
                )
            )
        );
        application.DecideEligibility(
            reviewer,
            applicant,
            6,
            Results(EligibilityCriteria.Pass),
            null,
            policy,
            due,
            due
        );
        Assert.Equal(ExpertApplicationStatus.Eligible, application.Status);
    }

    [Fact]
    public async Task Gate_2_is_not_sent_while_a_case_the_expert_booked_is_open()
    {
        // The check runs before anything is loaded, so the other dependencies are never touched
        var handler = new SubmitQualificationHandler(
            null!,
            null!,
            null!,
            null!,
            null!,
            null!,
            new OpenCases(1),
            null!,
            TimeProvider.System,
            null!
        );

        var error = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(
                new(new Applicant(Guid.NewGuid(), "expert@caps.test", true), Guid.NewGuid()),
                default
            )
        );
        Assert.Equal("APPLICANT_HAS_OPEN_CASES", error.Code);
    }

    private sealed class OpenCases(int count) : IClientCases
    {
        public Task<int> CountOpenAsync(Guid userId, CancellationToken ct) =>
            Task.FromResult(count);
    }
}
