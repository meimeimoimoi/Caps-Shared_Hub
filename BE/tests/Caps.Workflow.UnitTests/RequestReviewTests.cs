using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.Features.ReviewCases;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.UnitTests;

public sealed class RequestReviewTests
{
    private static readonly Guid Client = Guid.NewGuid();
    private static readonly Guid ExpertProfile = Guid.NewGuid();
    private static readonly Guid Expert = Guid.NewGuid();

    [Fact]
    public async Task A_booking_opens_a_case_awaiting_payment()
    {
        var cases = new FakeCases();

        var response = await Handler(cases, new FakeUnitOfWork()).HandleAsync(Command(), default);

        Assert.Equal(ReviewCaseStatus.AwaitingPayment, response.Status);
        Assert.Equal(ReviewCase.ContractVersion, Assert.Single(cases.Added).AgreedContractVersion);
    }

    [Fact]
    public async Task A_booking_without_agreeing_to_the_contract_is_not_booked()
    {
        var cases = new FakeCases();

        var e = await Assert.ThrowsAsync<AppException>(() =>
            Handler(cases, new FakeUnitOfWork())
                .HandleAsync(Command() with { ContractVersion = null }, default)
        );

        Assert.Equal("CONTRACT_NOT_AGREED", e.Code);
        Assert.Empty(cases.Added);
    }

    [Fact]
    public async Task A_document_with_an_open_case_is_not_booked_again_whatever_the_version()
    {
        var cases = new FakeCases();

        var e = await Assert.ThrowsAsync<AppException>(() =>
            Handler(cases, new FakeUnitOfWork(), documentHasOpenCase: true)
                .HandleAsync(Command(), default)
        );

        Assert.Equal("REVIEW_CASE_ALREADY_OPEN", e.Code);
        Assert.Equal(ErrorType.Conflict, e.Type);
        Assert.Empty(cases.Added);
    }

    [Fact]
    public async Task The_same_version_booked_twice_at_once_is_a_conflict()
    {
        var e = await Assert.ThrowsAsync<AppException>(() =>
            Handler(new FakeCases(), new FakeUnitOfWork(duplicate: true))
                .HandleAsync(Command(), default)
        );

        Assert.Equal("REVIEW_CASE_ALREADY_OPEN", e.Code);
        Assert.Equal(ErrorType.Conflict, e.Type);
    }

    [Fact]
    public async Task A_price_changed_since_the_client_saw_it_is_not_booked()
    {
        var cases = new FakeCases();

        var e = await Assert.ThrowsAsync<AppException>(() =>
            Handler(cases, new FakeUnitOfWork())
                .HandleAsync(Command() with { ExpectedFee = 1 }, default)
        );

        Assert.Equal("PRICE_CHANGED", e.Code);
        Assert.Empty(cases.Added);
    }

    [Theory]
    [InlineData("""{"title":"03.","sections":[]}""", false, true)]
    [InlineData("""{"companyName":"","expenses":{}}""", false, true)]
    [InlineData("""{"title":"03.","sections":[]}""", true, false)]
    [InlineData("""{"title":"03.","companyName":"ACME"}""", false, false)]
    public async Task An_empty_draft_without_a_template_is_not_sent_for_review(
        string content,
        bool hasTemplate,
        bool refused
    )
    {
        var cases = new FakeCases();
        var command = Command();
        var source = new DocumentVersion { Id = command.SourceVersionId, Content = content };

        var e = await Record.ExceptionAsync(() =>
            Handler(
                    cases,
                    new FakeUnitOfWork(),
                    source: source,
                    templateId: hasTemplate ? Guid.NewGuid() : null
                )
                .HandleAsync(command, default)
        );

        Assert.Equal(refused ? "DRAFT_EMPTY" : null, (e as AppException)?.Code);
        Assert.Equal(refused ? 0 : 1, cases.Added.Count);
    }

    [Fact]
    public void Only_running_cases_block_a_new_booking()
    {
        Assert.Contains(ReviewCaseStatus.AwaitingPayment, ReviewCase.OpenStatuses);
        Assert.Contains(ReviewCaseStatus.AwaitingAcceptance, ReviewCase.OpenStatuses);
        Assert.DoesNotContain(ReviewCaseStatus.ExpertDeclined, ReviewCase.OpenStatuses);
        Assert.DoesNotContain(ReviewCaseStatus.CancelledUnpaid, ReviewCase.OpenStatuses);
        Assert.DoesNotContain(ReviewCaseStatus.Completed, ReviewCase.OpenStatuses);
    }

    private static RequestReviewCommand Command() =>
        new(
            Client,
            "client@caps.test",
            Guid.NewGuid(),
            Guid.NewGuid(),
            ExpertProfile,
            "HUMAN_VERIFICATION",
            "Check my CIT return",
            null,
            ReviewCase.ContractVersion
        );

    private static RequestReviewHandler Handler(
        FakeCases cases,
        FakeUnitOfWork unitOfWork,
        bool documentHasOpenCase = false,
        DocumentVersion? source = null,
        Guid? templateId = null
    ) =>
        new(
            new FakeDocuments(templateId),
            new CaseDetailsTests.FakeSources(source),
            new FakeOfferings(),
            cases,
            new FakeOpenCases(documentHasOpenCase),
            unitOfWork,
            TimeProvider.System
        );

    // Only the booking check is used here
    private sealed class FakeOpenCases(bool open) : IReviewCaseLookup
    {
        public Task<bool> HasOpenCaseForUpdateAsync(Guid documentId, CancellationToken ct) =>
            Task.FromResult(open);

        public Task<IReadOnlyList<ReviewCase>> ListByIdsAsync(
            IReadOnlyCollection<Guid> ids,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<(int AsClient, int AsExpert)> CountOpenForUserAsync(
            Guid userId,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }

    private sealed class FakeDocuments(Guid? templateId) : IDocumentRepository
    {
        public Task<bool> OwnsVersionAsync(
            Guid userId,
            Guid documentId,
            Guid versionId,
            CancellationToken ct
        ) => Task.FromResult(true);

        public Task<Document?> GetByIdAsync(Guid id, CancellationToken ct = default) =>
            Task.FromResult<Document?>(new Document { Id = id, TemplateId = templateId });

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
        ) => throw new NotSupportedException();

        public Task AddAsync(Document document, CancellationToken ct = default) =>
            throw new NotSupportedException();
    }

    private sealed class FakeOfferings : IExpertOfferings
    {
        public Task<ReviewOffer?> FindAsync(
            Guid expertProfileId,
            string serviceCode,
            CancellationToken ct
        ) => Task.FromResult<ReviewOffer?>(Offers.Sample(expertProfileId, Expert));
    }

    private sealed class FakeUnitOfWork(bool duplicate = false) : IUnitOfWork
    {
        public Task<ITransaction> BeginTransactionAsync(CancellationToken ct) =>
            Task.FromResult<ITransaction>(new FakeTransaction());

        public Task SaveChangesAsync(CancellationToken ct) =>
            duplicate
                ? throw new UniqueConstraintException(new Exception("ux_review_case_open"))
                : Task.CompletedTask;
    }

    private sealed class FakeCases : IReviewCaseRepository
    {
        public Task<DateTimeOffset?> FindLastStatusAtAsync(
            Guid reviewCaseId,
            CancellationToken ct
        ) => Task.FromResult<DateTimeOffset?>(null);

        public List<ReviewCase> Added { get; } = [];

        public void Add(ReviewCase reviewCase) => Added.Add(reviewCase);

        public void AddHistory(ReviewStatusHistory history) { }

        public Task<ReviewCase?> FindForUpdateAsync(Guid reviewCaseId, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<Guid>> ListPendingIdsAsync(
            Guid expertUserId,
            string? serviceCode,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<ReviewCase?> FindAsync(Guid reviewCaseId, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<ReviewCase>> ListForUserAsync(
            Guid userId,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }

    private sealed class FakeTransaction : ITransaction
    {
        public Task CommitAsync(CancellationToken ct) => Task.CompletedTask;

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }
}
