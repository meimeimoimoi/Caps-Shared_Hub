using System.Security.Cryptography;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Disputes;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.UnitTests;

/// <summary>The one fix round between a delivery and a dispute, and the locked versions it leaves behind.</summary>
public sealed class FixRoundTests
{
    // A Tuesday
    private static readonly DateTimeOffset Now = new(2026, 12, 15, 2, 0, 0, TimeSpan.Zero);
    private static readonly Guid Profile = Guid.NewGuid();
    private static readonly Guid Expert = Guid.NewGuid();
    private static readonly Guid Client = Guid.NewGuid();
    private static readonly string[] Errors2 = ["Wrong VAT rate", " Page 2 missing "];
    private static readonly FixReply[] Replies =
    [
        new(true, "Rate corrected to 8%"),
        new(false, "Page 2 is in the appendix"),
    ];
    private static readonly byte[] Pdf = [.. "%PDF-1.7 test"u8];

    private static ReviewCase Delivered(int hoursLate = 0)
    {
        var reviewCase = ReviewCase
            .Request(
                Client,
                "client@caps.test",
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
        Deliver(
            reviewCase,
            reviewCase.DeliveryDeadline!.Value.AddHours(hoursLate),
            """{"vat":"10%"}"""
        );
        return reviewCase;
    }

    private static ReviewStatusHistory Deliver(
        ReviewCase reviewCase,
        DateTimeOffset at,
        string? content = null,
        FixReply[]? replies = null,
        string? summary = null,
        bool newFile = false
    ) =>
        reviewCase.Deliver(
            Profile,
            Expert,
            ReviewCase.Verified,
            summary ?? (replies is null ? "First result" : "Fixed result"),
            null,
            ["Article 9, CIT Law"],
            true,
            at,
            content,
            fixReplies: replies,
            newFile: newFile
        );

    private static ReviewCase Fixing(int hoursLate = 0)
    {
        var reviewCase = Delivered(hoursLate);
        reviewCase.RequestFix(Client, Errors2, reviewCase.DeliveredAt!.Value.AddHours(1));
        return reviewCase;
    }

    [Fact]
    public void A_dispute_waits_for_the_fix_round_unless_the_breach_is_serious()
    {
        var reviewCase = Delivered();
        var at = reviewCase.DeliveredAt!.Value;

        Assert.Equal(
            "FIX_FIRST",
            Errors.CodeOf(() =>
                reviewCase.OpenDispute(Client, "DELIVERABLE_INCOMPLETE", "VAT missing", at)
            )
        );
        Assert.Equal(ReviewCaseStatus.AwaitingAcceptance, reviewCase.Status);

        reviewCase.OpenDispute(Client, ReviewDispute.SeriousBreach, "Leaked my file", at);
        Assert.Equal(ReviewCaseStatus.Disputed, reviewCase.Status);
    }

    [Fact]
    public void The_client_lists_the_errors_once_and_the_case_stays_open()
    {
        var reviewCase = Fixing();

        Assert.Equal(ReviewCaseStatus.AwaitingFix, reviewCase.Status);
        Assert.Equal(
            ["Wrong VAT rate", "Page 2 missing"],
            reviewCase.FixItems!.Select(x => x.Error)
        );
        Assert.Equal(reviewCase.FixRequestedAt!.Value.AddDays(1), reviewCase.FixDeadline);
        Assert.Equal(reviewCase.FixDeadline, reviewCase.NextDeadline);
        Assert.Contains(reviewCase.Status, ReviewCase.OpenStatuses);
        Assert.Null(reviewCase.Outcome());
        reviewCase.EnsureChatOpen();
        // No new documents from the client during the fix
        Assert.Equal(
            "ATTACHMENTS_CLOSED",
            Errors.CodeOf(() =>
                reviewCase.AddAttachment(Client, "more.pdf", Pdf, [], reviewCase.UpdatedAt)
            )
        );

        Deliver(reviewCase, reviewCase.FixDeadline!.Value.AddMinutes(-1), null, Replies);
        Assert.False(reviewCase.FixAvailable);
        Assert.Equal(
            "FIX_NOT_AVAILABLE",
            Errors.CodeOf(() => reviewCase.RequestFix(Client, ["Again"], reviewCase.FixedAt!.Value))
        );
        reviewCase.OpenDispute(
            Client,
            "DELIVERABLE_INCOMPLETE",
            "Still wrong",
            reviewCase.FixedAt!.Value
        );
        Assert.Equal(ReviewCaseStatus.Disputed, reviewCase.Status);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(21)]
    public void A_fix_request_lists_1_to_20_errors(int count)
    {
        var reviewCase = Delivered();
        string[] errors = [.. Enumerable.Repeat("Wrong", count), " "];

        Assert.Equal(
            "FIX_ITEMS_INVALID",
            Errors.CodeOf(() =>
                reviewCase.RequestFix(Client, errors, reviewCase.DeliveredAt!.Value)
            )
        );
    }

    [Fact]
    public void Only_the_client_asks_and_only_before_the_acceptance_deadline()
    {
        var reviewCase = Delivered();

        Assert.Equal(
            "REVIEW_CASE_NOT_FOUND",
            Errors.CodeOf(() => reviewCase.RequestFix(Expert, Errors2, Now))
        );
        Assert.Equal(
            "CASE_DEADLINE_PASSED",
            Errors.CodeOf(() =>
                reviewCase.RequestFix(Client, Errors2, reviewCase.AcceptanceDeadline!.Value)
            )
        );
    }

    [Fact]
    public void Every_listed_error_needs_its_own_answer()
    {
        var reviewCase = Fixing();
        var at = reviewCase.FixRequestedAt!.Value.AddHours(1);

        foreach (var replies in new FixReply[]?[] { null, [Replies[0]], [Replies[0], null!] })
        {
            Assert.Equal(
                "FIX_REPLIES_INVALID",
                Errors.CodeOf(() => Deliver(reviewCase, at, null, replies))
            );
        }
        Assert.Equal(
            "TEXT_REQUIRED",
            Errors.CodeOf(() => Deliver(reviewCase, at, null, [Replies[0], new(false, " ")]))
        );
        Assert.Equal(ReviewCaseStatus.AwaitingFix, reviewCase.Status);
        Assert.Equal("First result", reviewCase.ReviewSummary);
        Assert.Equal(
            "CASE_DEADLINE_PASSED",
            Errors.CodeOf(() => Deliver(reviewCase, reviewCase.FixDeadline!.Value, null, Replies))
        );
    }

    // 2026-12-20: "fixed" over the very same result is refused; keeping the result with a reason is not
    [Fact]
    public void An_error_marked_fixed_needs_a_change_in_the_result()
    {
        const string same = "First result";
        // Other spacing is not a change
        const string sameJson = """{ "vat": "10%" }""";
        FixReply[] kept = [new(false, "8% ended in June"), new(false, "Page 2 is in the appendix")];

        void Refused(string? content)
        {
            var reviewCase = Fixing();
            var at = reviewCase.FixRequestedAt!.Value.AddHours(1);
            Assert.Equal(
                "FIX_UNCHANGED",
                Errors.CodeOf(() => Deliver(reviewCase, at, content, Replies, same))
            );
            // Still the expert's turn, nothing saved
            Assert.Equal(ReviewCaseStatus.AwaitingFix, reviewCase.Status);
            Assert.Null(reviewCase.FixItems![0].Fixed);
        }
        Refused(null);
        Refused(sameJson);

        void Accepted(
            string? content,
            FixReply[] replies,
            string summary = same,
            bool newFile = false
        )
        {
            var reviewCase = Fixing();
            var at = reviewCase.FixRequestedAt!.Value.AddHours(1);
            Deliver(reviewCase, at, content, replies, summary, newFile);
            Assert.Equal(ReviewCaseStatus.AwaitingAcceptance, reviewCase.Status);
        }
        Accepted(sameJson, kept);
        Accepted("""{"vat":"8%"}""", Replies);
        Accepted(null, Replies, "Rate corrected");
        Accepted(null, Replies, newFile: true);
    }

    [Fact]
    public void A_fix_after_a_late_delivery_keeps_the_late_refund_and_adds_no_second_violation()
    {
        var reviewCase = Fixing(hoursLate: 1);
        var firstDelivery = reviewCase.DeliveredAt;
        var refund = reviewCase.LateRefundPct;
        Assert.True(refund > 0);

        var history = Deliver(
            reviewCase,
            reviewCase.FixRequestedAt!.Value.AddHours(2),
            null,
            Replies
        );

        Assert.Equal(firstDelivery, reviewCase.DeliveredAt);
        Assert.Equal(refund, reviewCase.LateRefundPct);
        Assert.Null(reviewCase.ViolationOf(history));
        Assert.Equal([true, false], reviewCase.FixItems!.Select(x => x.Fixed!.Value));
        Assert.Equal(reviewCase.FixedAt!.Value.AddDays(1), reviewCase.AcceptanceDeadline);
        // Silence after the fix accepts it, like after the first delivery
        Assert.Equal(
            ReviewCaseStatus.AutoConfirmed,
            reviewCase.ExpireIfOverdue(reviewCase.AcceptanceDeadline!.Value)!.ToStatus
        );
    }

    [Fact]
    public void The_client_keeps_seeing_the_first_delivery_while_the_expert_works_on_the_fix()
    {
        var reviewCase = Fixing();
        var at = reviewCase.FixRequestedAt!.Value.AddHours(1);

        reviewCase.SaveRevision(Profile, """{"vat":"8"}""", at);

        static string? Vat(ReviewCase c, Guid viewer) =>
            ReviewCaseResponse.From(c, viewer).RevisedContent?.GetProperty("vat").GetString();
        Assert.Equal("10%", Vat(reviewCase, Client));
        Assert.Equal("8", Vat(reviewCase, Expert));

        // Delivered without sending the content again: the saved draft goes out
        Deliver(reviewCase, at, null, Replies);
        Assert.Equal("8", Vat(reviewCase, Client));
    }

    [Fact]
    public void Delivered_files_are_locked_and_files_of_the_fix_are_not()
    {
        var reviewCase = ReviewCaseInReview();
        var delivered = reviewCase.AddAttachment(Expert, "v2.pdf", Pdf, [], Now);
        Deliver(reviewCase, Now.AddMinutes(1));
        Assert.Equal(
            "ATTACHMENT_NOT_REMOVABLE",
            Errors.CodeOf(() =>
                reviewCase.EnsureAttachmentRemovable(Expert, delivered, Now.AddMinutes(2))
            )
        );

        reviewCase.RequestFix(Client, Errors2, Now.AddMinutes(3));
        var added = reviewCase.AddAttachment(
            Expert,
            "v3.pdf",
            [.. Pdf, 1],
            [delivered],
            Now.AddMinutes(4)
        );
        reviewCase.EnsureAttachmentRemovable(Expert, added, Now.AddHours(2));
        Assert.Equal(
            "ATTACHMENT_NOT_REMOVABLE",
            Errors.CodeOf(() =>
                reviewCase.EnsureAttachmentRemovable(Expert, delivered, Now.AddMinutes(5))
            )
        );
        // The same bytes under another name are still the same file
        Assert.Equal(
            "ATTACHMENT_DUPLICATE",
            Errors.CodeOf(() =>
                reviewCase.AddAttachment(Expert, "renamed.pdf", Pdf, [delivered], Now.AddMinutes(5))
            )
        );
    }

    [Fact]
    public void The_hash_of_a_result_survives_jsonb_and_catches_an_edit()
    {
        var reviewCase = Delivered();
        var version = DocumentVersion.ExpertReview(reviewCase, 2, Now);
        Assert.True(version.HashMatches());

        // jsonb sorts keys by length and adds spaces
        using var json = System.Text.Json.JsonDocument.Parse(version.Content);
        version.Content =
            "{ "
            + string.Join(
                ", ",
                json.RootElement.EnumerateObject()
                    .OrderBy(p => p.Name.Length)
                    .Select(p => $"\"{p.Name}\": {p.Value.GetRawText()}")
            )
            + " }";
        Assert.True(version.HashMatches());

        version.Content = version.Content.Replace(
            "First result",
            "Edited",
            StringComparison.Ordinal
        );
        Assert.False(version.HashMatches());

        // Hashed before the canonical form existed: cannot be re-checked, which is not a mismatch
        version.ContentHash = new string('A', 64);
        Assert.Null(version.HashMatches());
    }

    [Fact]
    public async Task The_evidence_shows_three_versions_and_keeps_steps_and_openings_for_the_admin()
    {
        var reviewCase = Delivered();
        var evidence = new FakeEvidence();
        evidence.Versions.Add(
            new DocumentVersion
            {
                Id = reviewCase.SourceVersionId,
                VersionNo = 1,
                VersionType = "EXTERNAL_FILE",
                FileUrl = "documents/cit",
                Content = """{"fileName":"cit.pdf"}""",
                ContentHash = Convert.ToHexStringLower(SHA256.HashData(Pdf)),
            }
        );
        evidence.Versions.Add(DocumentVersion.ExpertReview(reviewCase, 2, Now));
        evidence.Steps.Add(
            reviewCase.RequestFix(Client, Errors2, reviewCase.DeliveredAt!.Value.AddHours(1))
        );
        Deliver(reviewCase, reviewCase.UpdatedAt, null, Replies, "Second result");
        evidence.Versions.Add(DocumentVersion.ExpertReview(reviewCase, 3, Now));
        evidence.Opens.Add(new(reviewCase.Id, Expert, "cit.pdf", Now));

        Task<CaseEvidenceResponse> Read(Guid? userId, byte[] stored) =>
            new GetCaseEvidenceHandler(
                new FakeCases(reviewCase),
                evidence,
                new StoredFile(stored),
                TimeProvider.System
            ).HandleAsync(new(userId, reviewCase.Id), default);

        var seen = await Read(null, Pdf);
        Assert.Equal(["ORIGINAL", "DELIVERY", "FIXED"], seen.Versions.Select(x => x.Kind));
        Assert.Equal([null, "First result", "Second result"], seen.Versions.Select(x => x.Summary));
        Assert.All(seen.Versions, x => Assert.True(x.HashMatches));
        Assert.Equal(["Article 9, CIT Law"], seen.Versions[2].Citations);
        Assert.Equal(2, seen.Fix!.Items.Length);
        Assert.Equal(CaseParticipant.Client, Assert.Single(seen.Steps).Actor);
        Assert.Equal(CaseParticipant.Expert, Assert.Single(seen.FileOpens).Role);

        // A stored original that changed is reported, not hidden
        Assert.False((await Read(null, [.. Pdf, 0])).Versions[0].HashMatches);

        var forClient = await Read(Client, Pdf);
        Assert.Equal(3, forClient.Versions.Length);
        Assert.Empty(forClient.Steps);
        Assert.Empty(forClient.FileOpens);
        Assert.Equal(
            "REVIEW_CASE_NOT_FOUND",
            (await Assert.ThrowsAsync<AppException>(() => Read(Guid.NewGuid(), Pdf))).Code
        );
    }

    [Fact]
    public void Ignoring_a_fix_counts_and_the_client_withdrawing_does_not_undo_it()
    {
        var reviewCase = Fixing();
        var now = reviewCase.FixDeadline!.Value;
        var (dispute, escalated) = reviewCase.EscalateUnansweredFix(now)!.Value;
        Assert.Equal(ReviewCase.FixIgnoredViolation, reviewCase.ViolationOf(escalated));

        var withdrawn = reviewCase.WithdrawDispute(dispute, Client, now.AddHours(1));
        Assert.Null(reviewCase.ViolationOf(withdrawn));
        // The client took the first result, so the expert is paid as usual
        Assert.True(reviewCase.Settle().ExpertAmount > 0);
    }

    [Fact]
    public void A_dispute_the_client_opens_counts_only_once_upheld()
    {
        var reviewCase = Delivered();
        var (_, opened) = reviewCase.OpenDispute(
            Client,
            ReviewDispute.SeriousBreach,
            "Shared my file",
            reviewCase.DeliveredAt!.Value.AddHours(1)
        );
        Assert.Null(reviewCase.ViolationOf(opened));
    }

    private static ReviewCase ReviewCaseInReview()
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
        return reviewCase;
    }

    private sealed class FakeCases(ReviewCase reviewCase) : IReviewCaseRepository
    {
        public Task<DateTimeOffset?> FindLastStatusAtAsync(
            Guid reviewCaseId,
            CancellationToken ct
        ) => Task.FromResult<DateTimeOffset?>(null);

        public Task<ReviewCase?> FindForUpdateAsync(Guid reviewCaseId, CancellationToken ct) =>
            Task.FromResult<ReviewCase?>(reviewCase.Id == reviewCaseId ? reviewCase : null);

        public Task<ReviewCase?> FindAsync(Guid reviewCaseId, CancellationToken ct) =>
            FindForUpdateAsync(reviewCaseId, ct);

        public Task<IReadOnlyList<Guid>> ListPendingIdsAsync(
            Guid expertUserId,
            string? serviceCode,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<ReviewCase>> ListForUserAsync(
            Guid userId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public void Add(ReviewCase reviewCase) => throw new NotSupportedException();

        public void AddHistory(ReviewStatusHistory history) { }
    }

    internal sealed class StoredFile(byte[] content) : IObjectStorage
    {
        public Task PutAsync(string key, byte[] bytes, string contentType, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<Stream> OpenAsync(string key, CancellationToken ct) =>
            Task.FromResult<Stream>(new MemoryStream(content));

        public Task DeleteQuietlyAsync(string key) => throw new NotSupportedException();
    }
}
