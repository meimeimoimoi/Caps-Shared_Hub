using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.ReviewCases;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.UnitTests;

public sealed class CaseDetailsTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 1, 8, 0, 0, TimeSpan.Zero);
    private static readonly Guid ExpertProfile = Guid.NewGuid();
    private static readonly Guid Expert = Guid.NewGuid();
    private static readonly Guid Client = Guid.NewGuid();

    [Fact]
    public void A_running_or_unpaid_case_has_no_outcome()
    {
        Assert.Null(Booked().Outcome());
        Assert.Null(InReview().Outcome());
    }

    [Fact]
    public void Expert_file_access_requires_acceptance_and_ends_at_the_closed_case_deadline()
    {
        var pending = Paid();
        Assert.False(pending.CanOpenFiles(Expert, Now, null));
        Assert.True(pending.CanOpenFiles(Client, Now, null));

        var reviewCase = InReview();
        Assert.True(reviewCase.CanOpenFiles(Expert, Now, null));
        reviewCase.Deliver(
            ExpertProfile,
            Expert,
            ReviewCase.Verified,
            "Done",
            null,
            ["Article 9, CIT Law"],
            true,
            Now
        );
        reviewCase.Confirm(Client, Now);

        var expiry = Now.AddDays(ReviewCase.ExpertFileAccessDays);
        Assert.True(reviewCase.CanOpenFiles(Expert, expiry.AddTicks(-1), Now));
        Assert.False(reviewCase.CanOpenFiles(Expert, expiry, Now));
        Assert.False(reviewCase.CanOpenFiles(Expert, expiry.AddTicks(1), Now));
        Assert.False(reviewCase.CanOpenFiles(Expert, Now, null));
        Assert.True(reviewCase.CanOpenFiles(Client, expiry.AddTicks(1), Now));
    }

    [Fact]
    public void A_declined_request_was_refunded_in_full()
    {
        var reviewCase = Paid();
        reviewCase.Decline(ExpertProfile, Expert, "Busy", Now);

        Assert.Equal(new ReviewSettlement(1_000_000, 0, 0), reviewCase.Outcome());
    }

    [Fact]
    public void A_completed_case_shows_the_fee_split()
    {
        var reviewCase = InReview();
        reviewCase.Deliver(
            ExpertProfile,
            Expert,
            ReviewCase.Verified,
            "Done",
            null,
            ["Article 9, CIT Law"],
            true,
            Now
        );
        reviewCase.Confirm(Client, Now);

        Assert.Equal(new ReviewSettlement(0, 200_000, 800_000), reviewCase.Outcome());
    }

    [Fact]
    public async Task The_case_detail_lists_the_experts_questions()
    {
        var reviewCase = InReview();
        var (question, _) = reviewCase.RequestInformation(
            ExpertProfile,
            Expert,
            "Which year?",
            Now
        );

        var response = await new GetReviewCaseHandler(
            new FakeCases(reviewCase),
            new FakeInfoRequests(question),
            new FakeSources(null),
            TimeProvider.System
        ).HandleAsync(new(Client, reviewCase.Id), default);

        var shown = Assert.Single(response.InfoRequests!);
        Assert.Equal("Which year?", shown.Message);
        Assert.Equal(InfoRequest.Open, shown.Status);
        Assert.Equal(reviewCase.UpdatedAt, response.UpdatedAt);
        Assert.Null(response.Settlement);
    }

    [Fact]
    public async Task The_detail_carries_the_ai_draft_but_not_an_uploaded_files_details()
    {
        var reviewCase = InReview();
        var draft = new DocumentVersion
        {
            Id = reviewCase.SourceVersionId,
            VersionNo = 2,
            TemplateVersionId = Guid.NewGuid(),
            Content = """{"tax_rate":"22%"}""",
        };
        var upload = new DocumentVersion
        {
            Id = reviewCase.SourceVersionId,
            Content = """{"fileName":"a.pdf"}""",
            FileUrl = "documents/x/y",
        };

        var forDraft = await Detail(reviewCase, draft);
        var forUpload = await Detail(reviewCase, upload);

        Assert.Equal("22%", forDraft.SourceContent!.Value.GetProperty("tax_rate").GetString());
        Assert.Null(forDraft.RevisedContent);
        Assert.Null(forUpload.SourceContent);
        Assert.Equal("Phụ_lục_chuyển_lỗ_v2.docx", forDraft.SourceFileName);
        Assert.Equal("a.pdf", forUpload.SourceFileName);
        Assert.Equal("Thuế suất", forDraft.SourceFields!.Value[0].GetProperty("label").GetString());
        Assert.Null(forUpload.SourceFields);
    }

    // Pausing the template later must not take the form from a case already running
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task An_empty_draft_without_a_template_version_gets_its_documents_published_fields(
        bool paused
    )
    {
        var reviewCase = InReview();
        var template = Template.Create("03/TNDN", "Tax return", null, Now);
        template.SetActive(!paused);
        var published = TemplateVersion.SaveDraft(
            template,
            null,
            """[{"id":"revenue","type":"money","label":"[01] Revenue"}]""",
            Client,
            Now,
            2026
        );
        published.Publish(null);
        var empty = new DocumentVersion
        {
            Id = reviewCase.SourceVersionId,
            VersionNo = 1,
            Content = """{"title":"03.","sections":[]}""",
        };

        var detail = await new GetReviewCaseHandler(
            new FakeCases(reviewCase),
            new FakeInfoRequests(null),
            new FakeSources(empty),
            TimeProvider.System,
            new TitledDocuments("03.", template.Id),
            new DocumentHandlerTests.PublishedTemplates(published)
        ).HandleAsync(new(Client, reviewCase.Id), default);

        Assert.Equal(
            "[01] Revenue",
            detail.SourceFields!.Value[0].GetProperty("label").GetString()
        );
        Assert.Equal(published.Id.ToString(), detail.SourceTemplateVersionId);
    }

    [Fact]
    public async Task Staff_get_the_client_email_and_expert_of_known_cases_only()
    {
        var reviewCase = Booked();
        var handler = new ListCasePartiesHandler(new OneCase(reviewCase));

        // The same case twice and an unknown id: one row back
        var rows = await handler.HandleAsync(
            new([reviewCase.Id, reviewCase.Id, Guid.NewGuid()]),
            default
        );

        var row = Assert.Single(rows);
        Assert.Equal(
            (reviewCase.Id.ToString(), "client@caps.test", ExpertProfile.ToString()),
            (row.ReviewCaseId, row.RequesterEmail, row.ExpertProfileId)
        );
    }

    private sealed class OneCase(ReviewCase reviewCase) : IReviewCaseLookup
    {
        public Task<bool> HasOpenCaseForUpdateAsync(Guid documentId, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<(int AsClient, int AsExpert)> CountOpenForUserAsync(
            Guid userId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<ReviewCase>> ListByIdsAsync(
            IReadOnlyCollection<Guid> ids,
            CancellationToken ct
        ) =>
            Task.FromResult<IReadOnlyList<ReviewCase>>(
                ids.Contains(reviewCase.Id) ? [reviewCase] : []
            );
    }

    [Fact]
    public async Task An_expert_sees_the_tax_period_but_no_content_before_signing()
    {
        var reviewCase = Paid();
        var source = new DocumentVersion
        {
            Id = reviewCase.SourceVersionId,
            VersionNo = 1,
            Content = """{"title":"03.","sections":[]}""",
        };

        var detail = await Detail(reviewCase, source, Expert);

        Assert.Equal(new DateOnly(2025, 1, 1), detail.PeriodStart);
        Assert.Equal(new DateOnly(2025, 12, 31), detail.PeriodEnd);
        Assert.Null(detail.SourceContent);
        Assert.Null(detail.SourceFileName);
    }

    private static Task<Application.DTOs.Responses.ReviewCaseResponse> Detail(
        ReviewCase reviewCase,
        DocumentVersion source,
        Guid? viewer = null
    ) =>
        new GetReviewCaseHandler(
            new FakeCases(reviewCase),
            new FakeInfoRequests(null),
            new FakeSources(source),
            TimeProvider.System,
            new TitledDocuments("Phụ lục chuyển lỗ")
        ).HandleAsync(new(viewer ?? Client, reviewCase.Id), default);

    [Fact]
    public async Task Only_the_client_gets_the_experts_file_and_only_once_the_case_closed()
    {
        var reviewCase = InReview();
        reviewCase.Deliver(
            ExpertProfile,
            Expert,
            ReviewCase.Verified,
            "Done",
            null,
            ["Article 9, CIT Law"],
            true,
            Now
        );
        var evidence = new FakeEvidence();
        evidence.Versions.Add(DocumentVersion.ExpertReview(reviewCase, 2, Now));
        // A fix delivers again: the later version is the one the client keeps
        var fixedResult = DocumentVersion.ExpertReview(reviewCase, 3, Now);
        evidence.Versions.Add(fixedResult);
        Task<ReviewCaseResponse> Read(Guid viewer) =>
            new GetReviewCaseHandler(
                new FakeCases(reviewCase),
                new FakeInfoRequests(null),
                new FakeSources(null),
                TimeProvider.System,
                new TitledDocuments("03."),
                evidence: evidence
            ).HandleAsync(new(viewer, reviewCase.Id), default);

        Assert.Null((await Read(Client)).ResultVersionId);
        reviewCase.Confirm(Client, Now);
        Assert.Equal(fixedResult.Id, (await Read(Client)).ResultVersionId);
        Assert.Null((await Read(Expert)).ResultVersionId);
    }

    private sealed class TitledDocuments(string title, Guid? templateId = null)
        : IDocumentRepository
    {
        public Task<Document?> GetByIdAsync(Guid id, CancellationToken ct = default) =>
            Task.FromResult<Document?>(
                new Document
                {
                    Id = id,
                    Title = title,
                    TemplateId = templateId,
                    PeriodStart = new(2025, 1, 1),
                    PeriodEnd = new(2025, 12, 31),
                }
            );

        public Task<bool> OwnsVersionAsync(
            Guid userId,
            Guid documentId,
            Guid versionId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<(IReadOnlyList<Document> Items, int TotalCount)> GetPageByUserIdAsync(
            Guid userId,
            string? status,
            int page,
            int pageSize,
            CancellationToken ct = default
        ) => throw new NotSupportedException();

        public Task<string?> GetTemplateFieldSchemaAsync(
            Guid templateVersionId,
            CancellationToken ct = default
        ) => Task.FromResult<string?>("""[{"id":"tax_rate","label":"Thuế suất"}]""");

        public Task AddAsync(Document document, CancellationToken ct = default) =>
            throw new NotSupportedException();
    }

    // Shared with AdminDisputeHandlerTests: only the reviewed document version is ever looked up
    internal sealed class FakeSources(DocumentVersion? source, params ReviewAttachment[] files)
        : IReviewAttachmentRepository
    {
        public Task<DocumentVersion?> FindSourceAsync(Guid versionId, CancellationToken ct) =>
            Task.FromResult(source?.Id == versionId ? source : null);

        public Task<IReadOnlyList<ReviewAttachment>> ListAsync(
            Guid reviewCaseId,
            CancellationToken ct
        ) => Task.FromResult<IReadOnlyList<ReviewAttachment>>(files);

        public Task<ReviewAttachment?> FindAsync(
            Guid reviewCaseId,
            Guid attachmentId,
            CancellationToken ct
        ) => Task.FromResult(files.SingleOrDefault(x => x.Id == attachmentId));

        public void Add(ReviewAttachment attachment) => throw new NotSupportedException();

        public void Remove(ReviewAttachment attachment) => throw new NotSupportedException();
    }

    private static ReviewCase Booked() =>
        ReviewCase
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

    private static ReviewCase Paid()
    {
        var reviewCase = Booked();
        reviewCase.ConfirmPayment(Now.AddHours(-3));
        return reviewCase;
    }

    private static ReviewCase InReview()
    {
        var reviewCase = Paid();
        reviewCase.Accept(ExpertProfile, Expert, Now.AddHours(-2));
        return reviewCase;
    }

    internal sealed class FakeInfoRequests(InfoRequest? question) : IInfoRequestRepository
    {
        public Task<IReadOnlyList<InfoRequest>> ListAsync(
            Guid reviewCaseId,
            CancellationToken ct
        ) => Task.FromResult<IReadOnlyList<InfoRequest>>(question is null ? [] : [question]);

        public Task<InfoRequest?> FindOpenForUpdateAsync(Guid reviewCaseId, CancellationToken ct) =>
            Task.FromResult(question is { Status: InfoRequest.Open } ? question : null);

        public void Add(InfoRequest request) => throw new NotSupportedException();
    }

    internal sealed class FakeCases(ReviewCase reviewCase) : IReviewCaseRepository
    {
        public Task<DateTimeOffset?> FindLastStatusAtAsync(
            Guid reviewCaseId,
            CancellationToken ct
        ) =>
            // The last status change of a closed case is when it closed
            Task.FromResult<DateTimeOffset?>(
                ReviewCase.OpenStatuses.Contains(reviewCase.Status) ? null : reviewCase.UpdatedAt
            );

        public Task<ReviewCase?> FindAsync(Guid reviewCaseId, CancellationToken ct) =>
            Task.FromResult<ReviewCase?>(reviewCase.Id == reviewCaseId ? reviewCase : null);

        public Task<ReviewCase?> FindForUpdateAsync(Guid reviewCaseId, CancellationToken ct) =>
            throw new NotSupportedException();

        public void AddHistory(ReviewStatusHistory history) { }

        public void Add(ReviewCase reviewCase) => throw new NotSupportedException();

        public Task<IReadOnlyList<ReviewCase>> ListForUserAsync(
            Guid userId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<Guid>> ListPendingIdsAsync(
            Guid expertUserId,
            string? serviceCode,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }
}
