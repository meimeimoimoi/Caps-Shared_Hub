using Caps.Common.Domain;
using Caps.Expert.Domain.Applications;
using static Caps.Expert.Domain.Applications.ExpertApplicationStatus;

namespace Caps.Expert.UnitTests;

public sealed class IdentityDocumentTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 28, 8, 0, 0, TimeSpan.Zero);
    private static readonly Guid Applicant = Guid.NewGuid();
    private static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3];

    private static ExpertApplication NewDraft() =>
        ExpertApplication.Open(Guid.NewGuid(), null, Applicant, Now).Application;

    private static IdentityDocument Image(string kind, DateTimeOffset? uploaded = null) =>
        IdentityDocument.Create(NewDraft(), Applicant, kind, "image/png", 10, uploaded ?? Now);

    private static string Code(Action act) => Assert.Throws<AppException>(act).Code;

    [Fact]
    public void Both_cccd_sides_or_the_passport_page_complete_ev01_and_residence_alone_never_does()
    {
        var front = Image(IdentityDocument.Front);
        var back = Image(IdentityDocument.Back);
        Assert.False(IdentityDocument.CompletesLegalEvidence([front], Now));
        Assert.True(IdentityDocument.CompletesLegalEvidence([front, back], Now));
        Assert.True(
            IdentityDocument.CompletesLegalEvidence([Image(IdentityDocument.Passport)], Now)
        );
        Assert.False(
            IdentityDocument.CompletesLegalEvidence([Image(IdentityDocument.Residence)], Now)
        );
    }

    [Theory]
    [InlineData(IdentityDocument.Front, IdentityDocument.Back)]
    [InlineData(IdentityDocument.Back, IdentityDocument.Front)]
    public void Mixed_papers_and_a_missing_side_do_not_satisfy_ev01(
        string remaining,
        string removed
    )
    {
        var side = Image(remaining);
        var other = Image(removed);
        var passport = Image(IdentityDocument.Passport);
        Assert.Empty(IdentityDocument.EvidenceCodes([], [side, other, passport], Now));
        other.MarkErased(IdentityDocument.EraseReasons.Removed, Now);
        Assert.Empty(IdentityDocument.EvidenceCodes([], [side, other], Now));
        Assert.Empty(IdentityDocument.EvidenceCodes([], [side, other, passport], Now));
        Assert.Equal(
            "IDENTITY_MIXED",
            Code(() => IdentityDocument.EnsureCompatible([side], IdentityDocument.Passport, Now))
        );
        Assert.Equal(
            "IDENTITY_MIXED",
            Code(() => IdentityDocument.EnsureCompatible([passport], remaining, Now))
        );
        IdentityDocument.EnsureCompatible([side], removed, Now);
        IdentityDocument.EnsureCompatible([passport], IdentityDocument.Residence, Now);
        side.MarkErased(IdentityDocument.EraseReasons.Removed, Now);
        IdentityDocument.EnsureCompatible([side, other], IdentityDocument.Passport, Now);
        Assert.True(IdentityDocument.CompletesLegalEvidence([side, other, passport], Now));
    }

    [Fact]
    public void Unsent_images_stop_counting_after_24_hours_and_sent_ones_count_after_cleanup()
    {
        var passport = Image(IdentityDocument.Passport);
        var later = Now.AddHours(24);
        Assert.False(IdentityDocument.CompletesLegalEvidence([passport], later));
        passport.MarkSubmitted(later);
        Assert.Null(passport.SubmittedAt);

        var sent = Image(IdentityDocument.Passport);
        sent.MarkSubmitted(Now.AddHours(1));
        sent.MarkErased(IdentityDocument.EraseReasons.PurposeEnded, Now.AddDays(3));
        Assert.True(IdentityDocument.CompletesLegalEvidence([sent], Now.AddDays(30)));

        var removed = Image(IdentityDocument.Passport);
        removed.MarkErased(IdentityDocument.EraseReasons.Removed, Now);
        Assert.False(IdentityDocument.CompletesLegalEvidence([removed], Now));
    }

    [Fact]
    public void Images_are_erased_when_unsent_for_24_hours_or_when_gate_1_is_over()
    {
        var unsent = Image(IdentityDocument.Front);
        Assert.Null(unsent.DueErasure(Draft, null, Now.AddHours(23)));
        Assert.Equal("EXPIRED", unsent.DueErasure(Draft, null, Now.AddHours(24)));
        Assert.Equal("PURPOSE_ENDED", unsent.DueErasure(NotEligible, null, Now.AddHours(1)));

        var sent = Image(IdentityDocument.Front);
        sent.MarkSubmitted(Now);
        Assert.Null(sent.DueErasure(Submitted, null, Now.AddDays(40)));
        Assert.Null(sent.DueErasure(NeedMoreInformation, null, Now.AddDays(40)));
        foreach (var status in new[] { Eligible, CapabilityReview, Approved, Rejected })
        {
            Assert.Equal("PURPOSE_ENDED", sent.DueErasure(status, null, Now.AddDays(1)));
        }
        Assert.False(sent.CanRemove);

        // NOT_ELIGIBLE keeps the sent images until the applicant may apply again, then erases them
        var reapplyAt = Now.AddDays(30);
        Assert.Null(sent.DueErasure(NotEligible, reapplyAt, reapplyAt.AddTicks(-1)));
        Assert.Equal("PURPOSE_ENDED", sent.DueErasure(NotEligible, reapplyAt, reapplyAt));
        Assert.Equal("PURPOSE_ENDED", sent.DueErasure(NotEligible, null, Now.AddDays(1)));
    }

    [Theory]
    [InlineData(IdentityDocument.Front)]
    [InlineData(IdentityDocument.Back)]
    [InlineData(IdentityDocument.Passport)]
    [InlineData(IdentityDocument.Residence)]
    public void Each_hold_belongs_to_one_version_and_one_case(string kind)
    {
        var version = Image(kind);
        var admin = Guid.NewGuid();
        var hold = IdentityDocumentHold.Place(version, " Check document details ", admin, Now);
        Assert.Matches("^BT-[A-F0-9]{16}$", hold.CaseCode);
        Assert.Equal("Check document details", hold.Reason);
        Assert.Equal(version.Id, hold.DocumentId);
        Assert.Equal(admin, hold.PlacedBy);
        Assert.Equal("IDENTITY_HOLD_CONFLICT", Code(() => hold.Release("DT-001", admin, Now)));
        Assert.Null(hold.ReleasedAt);
        hold.Release(hold.CaseCode, admin, Now.AddDays(1));
        Assert.Equal(admin, hold.ReleasedBy);
        Assert.Equal(Now.AddDays(1), hold.ReleasedAt);
        Assert.Equal(
            "IDENTITY_HOLD_CONFLICT",
            Code(() => hold.Release(hold.CaseCode, admin, Now.AddDays(2)))
        );
        version.MarkErased("EXPIRED", Now.AddDays(2));
        Assert.Equal(
            "EVIDENCE_LOCKED",
            Code(() => IdentityDocumentHold.Place(version, "DT-001", admin, Now.AddDays(3)))
        );
    }

    [Theory]
    [InlineData("KN-2026-001")]
    [InlineData("DT-42")]
    public void Legacy_references_remain_valid(string code) =>
        Assert.Equal(code, IdentityDocumentHold.Normalize(code));

    [Fact]
    public void Placement_requires_a_bounded_reason()
    {
        foreach (var reason in new[] { null, "   ", new string('x', 501) })
        {
            Assert.Equal(
                "INVALID_HOLD_REASON",
                Code(() =>
                    IdentityDocumentHold.Place(
                        Image(IdentityDocument.Front),
                        reason,
                        Guid.NewGuid(),
                        Now
                    )
                )
            );
        }
    }

    [Theory]
    [InlineData("")]
    [InlineData("KN-")]
    [InlineData("anything")]
    [InlineData("KN-user@example.invalid")]
    [InlineData("DT-111111111111111111111111111111")]
    public void Free_text_is_not_a_case_code(string value)
    {
        Assert.Equal("INVALID_IDENTITY_CASE", Code(() => IdentityDocumentHold.Normalize(value)));
    }

    [Fact]
    public void Ev01_goes_only_to_the_identity_store()
    {
        Assert.Equal(
            "IDENTITY_STORE_ONLY",
            Code(() => ApplicationRules.ValidateFile("EV-01", Png))
        );
        var draft = NewDraft();
        var file = ExpertEvidence.Create(draft, Applicant, "EV-01", "id.png", "image/png", 10, Now);
        Assert.DoesNotContain("EV-01", IdentityDocument.EvidenceCodes([file], [], Now));
        Assert.Contains(
            "EV-01",
            IdentityDocument.EvidenceCodes([], [Image(IdentityDocument.Passport)], Now)
        );
        Assert.Equal(
            "RESIDENCE_NOT_REQUESTED",
            Code(() => IdentityDocument.EnsureAccepted(draft, IdentityDocument.Residence, []))
        );
        Assert.Equal(
            "IDENTITY_KIND_INVALID",
            Code(() => IdentityDocument.EnsureAccepted(draft, "SELFIE", []))
        );
        Assert.Equal(
            "IDENTITY_INVALID_TYPE",
            Code(() => IdentityDocument.ValidateImage("%PDF-1.4"u8.ToArray()))
        );
    }
}
