using Caps.Workflow.Application.Features.Attachments;
using Caps.Workflow.Application.Features.ReviewCases;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.UnitTests;

/// <summary>Situations from real use of the fix round, the dispute and the compensation claim (2026-12-19).</summary>
public sealed class DisputeRealCaseTests
{
    // A Tuesday
    private static readonly DateTimeOffset Now = new(2026, 12, 15, 2, 0, 0, TimeSpan.Zero);
    private static readonly Guid Profile = Guid.NewGuid();
    private static readonly Guid Expert = Guid.NewGuid();
    private static readonly Guid Client = Guid.NewGuid();
    private static readonly Guid Admin = Guid.NewGuid();
    private static readonly byte[] Pdf = [.. "%PDF-1.7 decision"u8];

    private static ReviewCase Delivered()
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
        reviewCase.Accept(Profile, Expert, Now);
        reviewCase.Deliver(
            Profile,
            Expert,
            ReviewCase.Verified,
            "Result",
            null,
            ["Article 9, CIT Law"],
            true,
            Now,
            """{"revenue":"900"}"""
        );
        return reviewCase;
    }

    private static (CompensationClaim Claim, ReviewAttachment Paper) Claim(ReviewCase reviewCase)
    {
        var (claim, paper, _) = reviewCase.SubmitClaim(
            Client,
            "Fined for a wrong rate",
            new(5_000_000, 0, 0),
            "decision.pdf",
            Pdf,
            null,
            Now.AddDays(3)
        );
        return (claim, paper);
    }

    [Fact]
    public async Task The_expert_sees_a_claims_paper_only_once_an_admin_accepted_it()
    {
        var reviewCase = Delivered();
        reviewCase.Confirm(Client, Now);
        var (claim, paper) = Claim(reviewCase);
        var cases = new CaseDetailsTests.FakeCases(reviewCase);
        var attachments = new CaseDetailsTests.FakeSources(null, paper);
        Task<Application.DTOs.Responses.AttachmentResponse[]> List(Guid userId) =>
            new ListAttachmentsHandler(cases, attachments).HandleAsync(
                new(userId, reviewCase.Id),
                default
            );

        // Still inside the 7 days the expert keeps the files
        Assert.Empty(await List(Expert));
        var open = new OpenAttachmentHandler(
            cases,
            attachments,
            new FixRoundTests.StoredFile(Pdf),
            new FakeEvidence(),
            new Clock(Now.AddDays(3))
        );
        var e = await Assert.ThrowsAsync<Caps.Common.Domain.AppException>(() =>
            open.HandleAsync(new(Expert, reviewCase.Id, paper.Id), default)
        );
        Assert.Equal("ATTACHMENT_NOT_FOUND", e.Code);
        Assert.Single(await List(Client));

        reviewCase.CheckClaim(claim, Admin, true, null, Now.AddDays(3));
        Assert.Single(await List(Expert));
        await open.HandleAsync(new(Expert, reviewCase.Id, paper.Id), default);
    }

    [Fact]
    public async Task The_expert_loses_a_draft_typed_in_the_app_like_the_files_seven_days_after_the_end()
    {
        var reviewCase = Delivered();
        reviewCase.Confirm(Client, Now);
        var draft = new DocumentVersion
        {
            Id = reviewCase.SourceVersionId,
            VersionNo = 1,
            Content = """{"revenue":"1000"}""",
        };
        async Task<(bool Source, bool Revised)> Sees(Guid userId, int days)
        {
            var detail = await new GetReviewCaseHandler(
                new CaseDetailsTests.FakeCases(reviewCase),
                new CaseDetailsTests.FakeInfoRequests(null),
                new CaseDetailsTests.FakeSources(draft),
                new Clock(Now.AddDays(days))
            ).HandleAsync(new(userId, reviewCase.Id), default);
            return (detail.SourceContent is not null, detail.RevisedContent is not null);
        }

        // The seventh day ends the access (prod's retention rule counts it exclusive)
        Assert.Equal((true, true), await Sees(Expert, 6));
        Assert.Equal((false, false), await Sees(Expert, 7));
        Assert.Equal((true, true), await Sees(Client, 8));
    }

    [Fact]
    public void Files_sent_to_answer_the_expert_do_not_use_up_the_evidence_of_a_dispute()
    {
        var reviewCase = Delivered();
        var (dispute, _) = reviewCase.OpenDispute(
            Client,
            ReviewDispute.SeriousBreach,
            "Sent my ledger to a competitor",
            Now.AddHours(1)
        );
        ReviewAttachment[] Files(DateTimeOffset at) =>
            [
                .. Enumerable
                    .Range(0, ReviewAttachment.MaxPerParty)
                    .Select(i =>
                        reviewCase.AddAttachment(
                            Client,
                            $"{at.Hour}-{i}.pdf",
                            [.. Pdf, (byte)i],
                            [],
                            at,
                            dispute
                        )
                    ),
            ];
        var answers = Files(Now.AddHours(-1));
        var at = Now.AddHours(2);

        reviewCase.AddAttachment(Client, "email.pdf", Pdf, answers, at, dispute);

        Assert.Equal(
            "ATTACHMENT_LIMIT",
            Errors.CodeOf(() =>
                reviewCase.AddAttachment(
                    Client,
                    "email.pdf",
                    Pdf,
                    [.. answers, .. Files(at)],
                    at,
                    dispute
                )
            )
        );
    }

    [Fact]
    public void An_admin_never_judges_a_case_they_are_a_party_of()
    {
        var disputed = Delivered();
        var (dispute, _) = disputed.OpenDispute(
            Client,
            ReviewDispute.SeriousBreach,
            "Leak",
            Now.AddHours(1)
        );
        var claimed = Delivered();
        claimed.Confirm(Client, Now);
        var (claim, _) = Claim(claimed);

        foreach (var party in new[] { Client, Expert })
        {
            Assert.Equal(
                "ADMIN_IS_PARTY",
                Errors.CodeOf(() =>
                    disputed.ResolveDispute(dispute, party, 50, "Mine", Now.AddDays(5))
                )
            );
            Assert.Equal(
                "ADMIN_IS_PARTY",
                Errors.CodeOf(() =>
                    claimed.CheckClaim(claim, party, party == Client, "Mine", Now.AddDays(5))
                )
            );
        }
    }

    private sealed class Clock(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }
}
