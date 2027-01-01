using System.Globalization;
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

    [Fact]
    public async Task A_draft_made_with_a_template_is_booked_only_as_that_template_even_without_one_on_its_document()
    {
        var cases = new FakeCases();
        var command = Command();
        var draft = new DocumentVersion { Id = command.SourceVersionId, Content = """{"a":1}""" };
        var handler = Handler(cases, new FakeUnitOfWork(), source: draft, checklist: Checklist());
        // An old AI draft of the CIT return, on a document that names no template
        draft.TemplateVersionId = Listed.Versions.Single().Id;

        var e = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(command with { DocumentType = "LETTER" }, default)
        );

        Assert.Equal("DOSSIER_INVALID", e.Code);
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
                    templateId: hasTemplate ? Listed.Id : null
                )
                .HandleAsync(command, default)
        );

        Assert.Equal(refused ? "DRAFT_EMPTY" : null, (e as AppException)?.Code);
        Assert.Equal(refused ? 0 : 1, cases.Added.Count);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task The_booking_keeps_the_supporting_files_and_locks_them(bool fromDraft)
    {
        var (cases, checklist, file) = (new FakeCases(), Checklist(), SupportingFile(Client));

        await Handler(
                cases,
                new FakeUnitOfWork(),
                templateId: fromDraft ? Listed.Id : null,
                checklist: checklist,
                file: file
            )
            .HandleAsync(WithFile(checklist, file), default);

        var kept = Assert.Single(Assert.Single(cases.Added).Dossier!.Rows);
        var version = file.Versions.Single();
        Assert.Equal(
            new DossierFile(file.Id, version.Id, "ledger.pdf", version.ContentHash),
            Assert.Single(kept.Files)
        );
        Assert.Equal(Document.InReview, file.Status);
        // Before signing the expert sees which papers came, not the names the client gave the files
        var booked = Assert.Single(cases.Added);
        static string NameFor(ReviewCase c, Guid viewer) =>
            Caps
                .Workflow.Application.DTOs.Responses.ReviewCaseResponse.From(c, viewer)
                .Dossier!.Rows[0]
                .Files[0]
                .FileName;
        Assert.Equal("", NameFor(booked, booked.ExpertUserId));
        Assert.Equal("ledger.pdf", NameFor(booked, Client));
    }

    [Theory]
    [InlineData("no type", "DOSSIER_INVALID")]
    [InlineData("old checklist", "CHECKLIST_CHANGED")]
    [InlineData("no answers", "DOSSIER_INVALID")]
    [InlineData("other owner", "DOCUMENT_NOT_FOUND")]
    [InlineData("other type", "DOSSIER_INVALID")]
    [InlineData("draft without its type", "CHECKLIST_CHANGED")]
    public async Task A_wrong_set_of_supporting_files_is_not_booked(string problem, string code)
    {
        var cases = new FakeCases();
        var checklist = Checklist();
        var file = SupportingFile(problem == "other owner" ? Expert : Client);
        var command = WithFile(checklist, file);
        command = problem switch
        {
            "no type" => command with { DocumentType = null },
            "draft without its type" => command with { DocumentType = null, ChecklistId = null },
            "old checklist" => command with { ChecklistId = Guid.NewGuid() },
            "no answers" => command with { Answers = null },
            "other type" => command with { DocumentType = "OTHER" },
            _ => command,
        };

        var e = await Assert.ThrowsAsync<AppException>(() =>
            Handler(
                    cases,
                    new FakeUnitOfWork(),
                    templateId: problem == "draft without its type" ? Listed.Id : null,
                    checklist: checklist,
                    file: file
                )
                .HandleAsync(command, default)
        );

        Assert.Equal(code, e.Code);
        Assert.Empty(cases.Added);
    }

    [Theory]
    [InlineData("upload", null)]
    [InlineData("its own draft", null)]
    [InlineData("a draft of the listed template", "DOSSIER_INVALID")]
    public async Task A_type_without_a_checklist_asks_for_the_document_only(
        string source,
        string? code
    )
    {
        var cases = new FakeCases();
        Guid? madeFrom = source switch
        {
            "upload" => null,
            "its own draft" => Unlisted.Id,
            _ => Listed.Id,
        };

        var e = await Record.ExceptionAsync(() =>
            Handler(cases, new FakeUnitOfWork(), templateId: madeFrom, checklist: Checklist())
                .HandleAsync(Command() with { DocumentType = Unlisted.Code }, default)
        );

        Assert.Equal(code, (e as AppException)?.Code);
        if (code is null)
        {
            Assert.Null(Assert.Single(cases.Added).Dossier);
        }
    }

    // Pausing closes booking too: the client's own file is no way around it
    [Fact]
    public async Task A_paused_template_takes_no_new_booking()
    {
        var cases = new FakeCases();
        Unlisted.SetActive(false);

        var e = await Assert.ThrowsAsync<AppException>(() =>
            Handler(cases, new FakeUnitOfWork(), checklist: Checklist())
                .HandleAsync(Command() with { DocumentType = Unlisted.Code }, default)
        );

        Assert.Equal("DOCUMENT_TYPE_NOT_OPEN", e.Code);
        Assert.Empty(cases.Added);
    }

    // A year opens with both a form and a paper list, and it is the year the period starts in
    [Theory]
    [InlineData("LETTER", new[] { 2026 }, 2026, null)]
    [InlineData("LETTER", new[] { 2026 }, 2025, "TAX_YEAR_NOT_OPEN")]
    [InlineData("LETTER", new[] { 2026 }, 2027, "TAX_YEAR_NOT_OPEN")]
    [InlineData("LETTER", new[] { 2026, 2025 }, 2025, null)]
    [InlineData("LETTER", new[] { 2026, 2025 }, 2026, null)]
    [InlineData("LETTER", new int[0], 2026, "DOCUMENT_TYPE_NOT_OPEN")]
    // The form of 2025 is there, its papers are not
    [InlineData("03/TNDN", new[] { 2026, 2025 }, 2025, "TAX_YEAR_NOT_OPEN")]
    public async Task Only_a_tax_year_with_a_form_and_its_papers_is_booked(
        string type,
        int[] publishedYears,
        int startYear,
        string? code
    )
    {
        var cases = new FakeCases();
        var list = Checklist();
        var template = Open(
            Template.Create(type, "Form", null, DateTimeOffset.UnixEpoch),
            publishedYears,
            type == "03/TNDN" ? list : null
        );

        var e = await Record.ExceptionAsync(() =>
            Handler(
                    cases,
                    new FakeUnitOfWork(),
                    checklist: list,
                    onlyTemplate: template,
                    periodStart: new(startYear, 1, 1)
                )
                .HandleAsync(Command() with { DocumentType = type }, default)
        );

        Assert.Equal(code, (e as AppException)?.Code);
        Assert.Equal(code is null ? 1 : 0, cases.Added.Count);
    }

    [Theory]
    [InlineData(12, null)]
    [InlineData(15, "WORKFLOW_DOCUMENT_INVALID_PERIOD")]
    [InlineData(24, "WORKFLOW_DOCUMENT_INVALID_PERIOD")]
    public async Task Two_years_are_never_booked_as_one_document(int months, string? code)
    {
        var cases = new FakeCases();

        var e = await Record.ExceptionAsync(() =>
            Handler(cases, new FakeUnitOfWork(), periodMonths: months)
                .HandleAsync(Command(), default)
        );

        Assert.Equal(code, (e as AppException)?.Code);
        Assert.Equal(code is null ? 1 : 0, cases.Added.Count);
    }

    [Fact]
    public async Task A_draft_is_never_booked_as_another_cheaper_type()
    {
        var cases = new FakeCases();

        var e = await Assert.ThrowsAsync<AppException>(() =>
            Handler(cases, new FakeUnitOfWork(), templateId: Unlisted.Id)
                .HandleAsync(Command() with { DocumentType = Listed.Code }, default)
        );

        Assert.Equal("DOSSIER_INVALID", e.Code);
        Assert.Empty(cases.Added);
    }

    [Theory]
    [InlineData(new[] { "AUDIT" }, "EXPERT_FIELD_MISSING")]
    [InlineData(new[] { "TAX_FINALIZATION" }, null)]
    public async Task Only_an_expert_with_one_of_the_template_fields_can_be_booked(
        string[] expertFields,
        string? code
    )
    {
        var cases = new FakeCases();
        var template = Template.Create(
            "03-2/TNDN",
            "Loss carry-forward",
            null,
            DateTimeOffset.UnixEpoch
        );
        Open(template);
        template.SetExpertFields(["CORPORATE_INCOME_TAX", "TAX_FINALIZATION"]);

        var e = await Record.ExceptionAsync(() =>
            Handler(
                    cases,
                    new FakeUnitOfWork(),
                    extraTemplate: template,
                    expertFields: expertFields
                )
                .HandleAsync(Command() with { DocumentType = template.Code }, default)
        );

        Assert.Equal(code, (e as AppException)?.Code);
        Assert.Equal(code is null ? 1 : 0, cases.Added.Count);
    }

    // Prices are per document type, so a booking without a known one has no price
    [Theory]
    [InlineData(null)]
    [InlineData("NOT-A-TYPE")]
    public async Task An_upload_must_name_a_known_document_type(string? type)
    {
        var cases = new FakeCases();

        var e = await Assert.ThrowsAsync<AppException>(() =>
            Handler(cases, new FakeUnitOfWork())
                .HandleAsync(Command() with { DocumentType = type }, default)
        );

        Assert.Equal("DOSSIER_INVALID", e.Code);
        Assert.Empty(cases.Added);
    }

    // The expert's price for the type is booked, and the client must have seen it; a type not priced or turned off is refused
    [Theory]
    [InlineData(3_000_000L, true, 3_000_000L, null)]
    [InlineData(null, true, null, "DOCUMENT_TYPE_NOT_TAKEN")]
    [InlineData(3_000_000L, true, 1_000_000L, "PRICE_CHANGED")]
    [InlineData(3_000_000L, false, null, "DOCUMENT_TYPE_NOT_TAKEN")]
    // No price seen is never booked silently: the current price comes back to confirm
    [InlineData(3_000_000L, true, null, "PRICE_CHANGED")]
    public async Task A_document_type_books_its_own_price_or_is_refused_when_not_taken(
        long? typeFee,
        bool accepting,
        long? expectedFee,
        string? code
    )
    {
        var cases = new FakeCases();
        var types = new[] { new DocumentTypePrice(Listed.Code, typeFee, accepting) };

        var e = await Record.ExceptionAsync(() =>
            Handler(cases, new FakeUnitOfWork(), types: types)
                .HandleAsync(
                    Command() with
                    {
                        DocumentType = Listed.Code,
                        ExpectedFee = expectedFee,
                    },
                    default
                )
        );

        Assert.Equal(code, (e as AppException)?.Code);
        if (code is null)
            Assert.Equal(expectedFee, Assert.Single(cases.Added).Fee);
    }

    [Fact]
    public async Task A_type_without_expert_fields_is_not_open_yet()
    {
        var cases = new FakeCases();
        var closed = Template.Create("03-8/TNDN", "Allocation", null, DateTimeOffset.UnixEpoch);

        var e = await Record.ExceptionAsync(() =>
            Handler(cases, new FakeUnitOfWork(), extraTemplate: closed)
                .HandleAsync(Command() with { DocumentType = closed.Code }, default)
        );

        Assert.Equal("DOCUMENT_TYPE_NOT_OPEN", (e as AppException)?.Code);
        Assert.Empty(cases.Added);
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

    private RequestReviewCommand Command() =>
        new(
            Client,
            "client@caps.test",
            Guid.NewGuid(),
            Guid.NewGuid(),
            ExpertProfile,
            "HUMAN_VERIFICATION",
            "Check my CIT return",
            null,
            ReviewCase.ContractVersion,
            ExpectedFee: 1_000_000,
            DocumentType: Listed.Code,
            SupplementNo: 0
        );

    [Theory]
    [InlineData("2026-01-01", "2026-12-31", 0, true, null)]
    [InlineData("2026-01-01", "2026-12-31", 2, true, null)]
    [InlineData("2026-01-01", "2026-12-31", null, false, null)]
    // A fiscal year, part of a year or a first period is not booked
    [InlineData("2026-04-01", "2027-03-31", 0, true, "WORKFLOW_DOCUMENT_INVALID_PERIOD")]
    [InlineData("2026-01-01", "2026-06-30", 0, true, "WORKFLOW_DOCUMENT_INVALID_PERIOD")]
    [InlineData("2026-03-05", "2027-03-31", 0, true, "WORKFLOW_DOCUMENT_INVALID_PERIOD")]
    // The form asks, or it does not
    [InlineData("2026-01-01", "2026-12-31", null, true, "FILING_INVALID")]
    [InlineData("2026-01-01", "2026-12-31", 0, false, "FILING_INVALID")]
    [InlineData("2026-01-01", "2026-12-31", -1, true, "FILING_INVALID")]
    public void A_booked_return_is_one_calendar_year_and_says_which_filing_it_is(
        string start,
        string end,
        int? supplementNo,
        bool asks,
        string? code
    )
    {
        var document = new Document
        {
            PeriodStart = DateOnly.Parse(start, CultureInfo.InvariantCulture),
            PeriodEnd = DateOnly.Parse(end, CultureInfo.InvariantCulture),
        };

        var e = Record.Exception(() => document.DescribeFiling(supplementNo, asks));

        Assert.Equal(code, (e as AppException)?.Code);
        if (code is null)
            Assert.Equal(supplementNo, document.SupplementNo);
    }

    private RequestReviewCommand WithFile(ReviewChecklist checklist, Document file) =>
        Command() with
        {
            DocumentType = checklist.DocumentType,
            ChecklistId = checklist.Id,
            Answers = [new("LEDGER", DossierStatus.Attached, [file.Versions.Single().Id])],
        };

    private readonly Template Listed = Open(
        Template.Create("03/TNDN", "CIT return", null, DateTimeOffset.UnixEpoch)
    );
    private readonly Template Unlisted = Open(
        Template.Create("LETTER", "Letter", null, DateTimeOffset.UnixEpoch)
    );

    // Versions approved per year; with a list, its own year binds it and other years bind a list retired since
    private static Template Open(
        Template template,
        int[]? publishedYears = null,
        ReviewChecklist? list = null
    )
    {
        template.SetExpertFields(["CORPORATE_INCOME_TAX"]);
        TemplateVersion? current = null;
        foreach (var year in publishedYears ?? [])
        {
            var next = TemplateVersion.SaveDraft(
                template,
                current,
                """[{"id":"taxYear","label":"Tax year","type":"year"}]""",
                Expert,
                DateTimeOffset.UnixEpoch,
                year
            );
            next.Publish(
                current,
                list is null ? null
                    : year == list.TaxYear ? list
                    : Checklist(year)
            );
            template.Versions.Add(next);
            current = next;
        }
        return template;
    }

    private static ReviewChecklist Checklist(int taxYear = 2026)
    {
        var checklist = ReviewChecklist.SaveDraft(
            null,
            "03/TNDN",
            taxYear,
            [new("LEDGER", "Ledger", ChecklistLevel.Required, "purpose", "basis")],
            Expert,
            DateTimeOffset.UnixEpoch
        );
        checklist.Publish(null, Expert, DateTimeOffset.UnixEpoch);
        return checklist;
    }

    private static Document SupportingFile(Guid owner) =>
        Document.Upload(
            owner,
            "Ledger",
            new(2026, 1, 1),
            new(2026, 12, 31),
            "ledger.pdf",
            [.. "%PDF-1.7 test"u8],
            DateTimeOffset.UnixEpoch,
            supporting: true
        );

    private RequestReviewHandler Handler(
        FakeCases cases,
        FakeUnitOfWork unitOfWork,
        bool documentHasOpenCase = false,
        DocumentVersion? source = null,
        Guid? templateId = null,
        ReviewChecklist? checklist = null,
        Document? file = null,
        Template? extraTemplate = null,
        string[]? expertFields = null,
        DocumentTypePrice[]? types = null,
        bool missingChecklist = false,
        bool unreleased = false,
        Template? onlyTemplate = null,
        DateOnly? periodStart = null,
        int periodMonths = 12
    )
    {
        Template[] templates =
            onlyTemplate is not null ? [onlyTemplate]
            : extraTemplate is null ? [Listed, Unlisted]
            : [Listed, Unlisted, extraTemplate];
        // A template passed alone brings its own versions
        foreach (
            var template in templates.Where(t =>
                onlyTemplate is null && t.IsOpenForReview && t.Versions.Count == 0
            )
        )
        {
            var version = TemplateVersion.SaveDraft(
                template,
                null,
                """[{"id":"taxYear","label":"Tax year","type":"year"}]""",
                Expert,
                DateTimeOffset.UnixEpoch,
                2026
            );
            if (!unreleased)
                version.Publish(null, template == Listed ? checklist : null);
            template.Versions.Add(version);
        }
        return new(
            new FakeDocuments(templateId, file, periodStart ?? new(2026, 1, 1), periodMonths),
            new CaseDetailsTests.FakeSources(source ?? file?.Versions.Single()),
            new FakeOfferings(expertFields, types),
            cases,
            new FakeOpenCases(documentHasOpenCase),
            new FakeChecklists(missingChecklist ? null : checklist),
            new AdminTemplateQueryTests.FakeTemplates(templates),
            unitOfWork,
            TimeProvider.System
        );
    }

    [Theory]
    [InlineData(true, "DOCUMENT_TYPE_NOT_OPEN")]
    [InlineData(false, "DOCUMENT_TYPE_NOT_OPEN")]
    public async Task Unpublished_or_broken_configuration_never_skips_the_checklist(
        bool unreleased,
        string expected
    )
    {
        var cases = new FakeCases();
        var handler = Handler(
            cases,
            new FakeUnitOfWork(),
            checklist: Checklist(),
            missingChecklist: true,
            unreleased: unreleased
        );
        var error = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(Command(), default)
        );
        Assert.Equal(expected, error.Code);
        Assert.Empty(cases.Added);
    }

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

    internal sealed class FakeChecklists(ReviewChecklist? published) : IReviewChecklistRepository
    {
        public Task<IReadOnlyList<ReviewChecklist>> ListAsync(
            bool publishedOnly,
            CancellationToken ct
        ) => Task.FromResult<IReadOnlyList<ReviewChecklist>>(published is null ? [] : [published]);

        public Task<ReviewChecklist?> FindForUpdateAsync(Guid id, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<ReviewChecklist?> FindLatestForUpdateAsync(
            string? documentType,
            int taxYear,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<ReviewChecklist?> FindPublishedAsync(
            string documentType,
            int taxYear,
            CancellationToken ct
        ) =>
            Task.FromResult(
                published?.DocumentType == documentType && published.TaxYear == taxYear
                    ? published
                    : null
            );

        public void Add(ReviewChecklist checklist) => throw new NotSupportedException();
    }

    private sealed class FakeDocuments(
        Guid? templateId,
        Document? file,
        DateOnly periodStart,
        int periodMonths
    ) : IDocumentRepository
    {
        public Task<bool> OwnsVersionAsync(
            Guid userId,
            Guid documentId,
            Guid versionId,
            CancellationToken ct
        ) => Task.FromResult(true);

        public Task<Document?> GetByIdAsync(Guid id, CancellationToken ct = default) =>
            Task.FromResult<Document?>(
                id == file?.Id
                    ? file
                    : new Document
                    {
                        Id = id,
                        TemplateId = templateId,
                        PeriodStart = periodStart,
                        PeriodEnd = periodStart.AddMonths(periodMonths).AddDays(-1),
                    }
            );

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

    private sealed class FakeOfferings(string[]? expertFields, DocumentTypePrice[]? types)
        : IExpertOfferings
    {
        public Task<ReviewOffer?> FindAsync(
            Guid expertProfileId,
            string serviceCode,
            CancellationToken ct,
            Guid? requesterUserId = null
        ) =>
            // A new booking must name the requester so the expert service can refuse expert accounts
            requesterUserId is null
                ? throw new InvalidOperationException("The booking did not name the requester.")
                : Task.FromResult<ReviewOffer?>(
                    Offers.Sample(expertProfileId, Expert) with
                    {
                        ExpertFields = expertFields ?? ["CORPORATE_INCOME_TAX"],
                        // Every type these tests book is taken at the sample price unless a test says otherwise
                        DocumentTypes =
                            types
                            ??
                            [
                                .. new[] { "03/TNDN", "LETTER", "03-2/TNDN", "03-8/TNDN" }.Select(
                                    code => new DocumentTypePrice(code, 1_000_000, true)
                                ),
                            ],
                    }
                );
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
