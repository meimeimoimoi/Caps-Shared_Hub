using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Attachments;
using Caps.Workflow.Application.Features.Documents;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.UnitTests;

public sealed class AttachmentHandlerTests
{
    private static readonly Guid ExpertProfile = Guid.NewGuid();
    private static readonly Guid Expert = Guid.NewGuid();
    private static readonly Guid Client = Guid.NewGuid();
    private static readonly byte[] Pdf = [.. "%PDF-1.7 test"u8];

    [Fact]
    public async Task An_upload_stores_the_bytes_and_records_the_file()
    {
        var run = new Run();

        var response = await run.Upload(Client);

        var key = Assert.Single(run.Storage.Files.Keys);
        Assert.Equal($"review-cases/{run.Case.Id}/{response.Id}", key);
        Assert.Equal(FileSignature.Pdf, response.ContentType);
        Assert.Single(run.Attachments.Stored);
        Assert.True(run.UnitOfWork.Committed);
    }

    [Fact]
    public async Task A_failed_save_removes_the_stored_file()
    {
        var run = new Run(saveFails: true);

        await Assert.ThrowsAsync<InvalidOperationException>(() => run.Upload(Client));

        Assert.Empty(run.Storage.Files);
        Assert.Single(run.Storage.Deleted);
    }

    [Fact]
    public async Task Evidence_past_the_statement_deadline_stores_nothing()
    {
        var run = new Run(disputedLongAgo: true);

        var e = await Assert.ThrowsAsync<AppException>(() => run.Upload(Client));

        Assert.Equal("DISPUTE_EVIDENCE_CLOSED", e.Code);
        Assert.Empty(run.Storage.Files);
    }

    [Fact]
    public async Task A_full_case_stores_nothing()
    {
        var run = new Run(existing: ReviewAttachment.MaxPerParty);

        var e = await Assert.ThrowsAsync<AppException>(() => run.Upload(Client));

        Assert.Equal("ATTACHMENT_LIMIT", e.Code);
        Assert.Empty(run.Storage.Files);
    }

    [Fact]
    public async Task The_same_file_twice_is_refused_and_stores_nothing_more()
    {
        var run = new Run();
        await run.Upload(Client);

        var e = await Assert.ThrowsAsync<AppException>(() => run.Upload(Client));

        Assert.Equal("ATTACHMENT_DUPLICATE", e.Code);
        Assert.Single(run.Storage.Files);
    }

    [Fact]
    public async Task Parties_list_the_files_and_nobody_else()
    {
        var run = new Run();
        await run.Upload(Client);
        var handler = new ListAttachmentsHandler(run.Cases, run.Attachments);

        // Until the client sends the answer the file is a draft the expert does not see
        Assert.Empty(await handler.HandleAsync(new(Expert, run.Case.Id), default));
        run.SendAnswer();
        var forClient = await handler.HandleAsync(new(Expert, run.Case.Id), default);
        var e = await Assert.ThrowsAsync<AppException>(() =>
            handler.HandleAsync(new(Guid.NewGuid(), run.Case.Id), default)
        );

        Assert.Single(forClient);
        Assert.Equal("REVIEW_CASE_NOT_FOUND", e.Code);
    }

    [Fact]
    public async Task A_party_opens_a_file_of_the_case()
    {
        var run = new Run();
        var uploaded = await run.Upload(Client);
        run.SendAnswer();

        var file = await new OpenAttachmentHandler(
            run.Cases,
            run.Attachments,
            run.Storage,
            run.Evidence,
            TimeProvider.System
        ).HandleAsync(new(Expert, run.Case.Id, Guid.Parse(uploaded.Id)), default);

        Assert.Equal(FileSignature.Pdf, file.ContentType);
        Assert.Equal("tax.pdf", file.FileName);
        var opened = Assert.Single(run.Evidence.Opens);
        Assert.Equal((Expert, "tax.pdf"), (opened.UserId, opened.FileName));
        await using var reader = new MemoryStream();
        await file.Content.CopyToAsync(reader);
        Assert.Equal(Pdf, reader.ToArray());
    }

    [Fact]
    public async Task The_papers_sent_with_the_booking_are_listed_and_open_for_both_parties()
    {
        var version = new DocumentVersion
        {
            Id = Guid.NewGuid(),
            VersionNo = 1,
            FileUrl = "documents/ledger",
            Content =
                """{"fileName":"ledger.pdf","contentType":"application/pdf","sizeBytes":13}""",
        };
        var run = new Run(
            dossier: new(
                Guid.NewGuid(),
                "03/TNDN",
                2026,
                [
                    new(
                        "LEDGER",
                        "Ledger",
                        ChecklistLevel.Required,
                        DossierStatus.Attached,
                        [new(Guid.NewGuid(), version.Id, "ledger.pdf", "hash")]
                    ),
                ]
            )
        );
        run.Attachments.Versions.Add(version);
        run.Storage.Files["documents/ledger"] = Pdf;
        await run.Upload(Client);
        run.SendAnswer();
        var open = new OpenAttachmentHandler(
            run.Cases,
            run.Attachments,
            run.Storage,
            run.Evidence,
            TimeProvider.System
        );

        var listed = await new ListAttachmentsHandler(run.Cases, run.Attachments).HandleAsync(
            new(Expert, run.Case.Id),
            default
        );

        Assert.Equal(["Ledger", null], listed.Select(x => x.PaperName));
        Assert.Equal(
            (version.Id.ToString(), "ledger.pdf", 13L, Client.ToString()),
            (listed[0].Id, listed[0].FileName, listed[0].SizeBytes, listed[0].UploadedBy)
        );
        foreach (var party in new[] { Client, Expert })
        {
            var file = await open.HandleAsync(new(party, run.Case.Id, version.Id), default);
            Assert.Equal(("application/pdf", "ledger.pdf"), (file.ContentType, file.FileName));
        }
        var e = await Assert.ThrowsAsync<AppException>(() =>
            open.HandleAsync(new(Guid.NewGuid(), run.Case.Id, version.Id), default)
        );
        Assert.Equal("REVIEW_CASE_NOT_FOUND", e.Code);
    }

    [Fact]
    public async Task A_file_of_another_case_is_not_found()
    {
        var run = new Run();

        var e = await Assert.ThrowsAsync<AppException>(() =>
            new OpenAttachmentHandler(
                run.Cases,
                run.Attachments,
                run.Storage,
                run.Evidence,
                TimeProvider.System
            ).HandleAsync(new(Client, run.Case.Id, Guid.NewGuid()), default)
        );

        Assert.Equal("ATTACHMENT_NOT_FOUND", e.Code);
    }

    [Fact]
    public async Task The_expert_opens_the_uploaded_source_file()
    {
        var run = new Run();
        var key = run.UploadedSource("""{"fileName":"tax.pdf","contentType":"application/pdf"}""");
        var handler = new OpenSourceFileHandler(
            run.Cases,
            run.Attachments,
            run.Storage,
            run.Evidence,
            TimeProvider.System
        );

        var file = await handler.HandleAsync(new(Expert, run.Case.Id), default);

        Assert.Equal(("application/pdf", "tax.pdf"), (file.ContentType, file.FileName));
        await using var reader = new MemoryStream();
        await file.Content.CopyToAsync(reader);
        Assert.Equal(Pdf, reader.ToArray());
        Assert.True(run.Storage.Files.ContainsKey(key));
    }

    [Fact]
    public async Task A_source_without_recorded_details_still_downloads()
    {
        var run = new Run();
        run.UploadedSource("{}");

        var file = await new OpenSourceFileHandler(
            run.Cases,
            run.Attachments,
            run.Storage,
            run.Evidence,
            TimeProvider.System
        ).HandleAsync(new(Client, run.Case.Id), default);

        Assert.Equal(
            ("application/octet-stream", "document-v1"),
            (file.ContentType, file.FileName)
        );
    }

    [Fact]
    public async Task A_version_built_in_the_app_has_no_file()
    {
        var run = new Run();
        run.Attachments.Versions.Add(
            new DocumentVersion
            {
                Id = run.Case.SourceVersionId,
                VersionNo = 1,
                Content = "{}",
            }
        );

        var e = await Assert.ThrowsAsync<AppException>(() =>
            new OpenSourceFileHandler(
                run.Cases,
                run.Attachments,
                run.Storage,
                run.Evidence,
                TimeProvider.System
            ).HandleAsync(new(Expert, run.Case.Id), default)
        );

        Assert.Equal("ATTACHMENT_NOT_FOUND", e.Code);
    }

    [Fact]
    public async Task The_expert_sees_a_draft_source_filled_into_its_template_as_the_client()
    {
        var run = new Run();
        run.Attachments.Versions.Add(
            new DocumentVersion
            {
                Id = run.Case.SourceVersionId,
                VersionNo = 1,
                Content = "{}",
            }
        );
        var export = new ExportSpy();

        var file = await new OpenSourceFileHandler(
            run.Cases,
            run.Attachments,
            run.Storage,
            run.Evidence,
            TimeProvider.System,
            export
        ).HandleAsync(new(Expert, run.Case.Id), default);

        Assert.Equal("draft.docx", file.FileName);
        Assert.Equal(
            new OpenDocumentVersionFile.OpenDocumentVersionFileQuery(
                run.Case.DocumentId,
                run.Case.SourceVersionId,
                Client,
                "docx"
            ),
            export.Query
        );
    }

    private sealed class ExportSpy
        : IQueryHandler<OpenDocumentVersionFile.OpenDocumentVersionFileQuery, AttachmentFile>
    {
        public OpenDocumentVersionFile.OpenDocumentVersionFileQuery? Query { get; private set; }

        public Task<AttachmentFile> HandleAsync(
            OpenDocumentVersionFile.OpenDocumentVersionFileQuery query,
            CancellationToken ct
        )
        {
            Query = query;
            return Task.FromResult(
                new AttachmentFile(new MemoryStream(), "application/docx", "draft.docx")
            );
        }
    }

    [Fact]
    public async Task Nobody_else_opens_the_source_file()
    {
        var run = new Run();
        run.UploadedSource("{}");

        var e = await Assert.ThrowsAsync<AppException>(() =>
            new OpenSourceFileHandler(
                run.Cases,
                run.Attachments,
                run.Storage,
                run.Evidence,
                TimeProvider.System
            ).HandleAsync(new(Guid.NewGuid(), run.Case.Id), default)
        );

        Assert.Equal("REVIEW_CASE_NOT_FOUND", e.Code);
    }

    [Theory]
    [InlineData(6, true)]
    [InlineData(8, false)]
    public async Task The_expert_loses_the_files_a_week_after_the_case_closes(
        int completedDaysAgo,
        bool expertOpens
    )
    {
        var run = new Run(completedDaysAgo: completedDaysAgo);
        run.UploadedSource("{}");
        var handler = new OpenSourceFileHandler(
            run.Cases,
            run.Attachments,
            run.Storage,
            run.Evidence,
            TimeProvider.System
        );

        var forClient = await handler.HandleAsync(new(Client, run.Case.Id), default);
        var forExpert = await Record.ExceptionAsync(() =>
            handler.HandleAsync(new(Expert, run.Case.Id), default)
        );

        Assert.Equal("document-v1", forClient.FileName);
        if (expertOpens)
        {
            Assert.Null(forExpert);
        }
        else
        {
            Assert.Equal("ATTACHMENT_NOT_FOUND", Assert.IsType<AppException>(forExpert).Code);
        }
    }

    private sealed class Run
    {
        public Run(
            bool saveFails = false,
            int existing = 0,
            bool disputedLongAgo = false,
            int? completedDaysAgo = null,
            ReviewDossier? dossier = null
        )
        {
            var now = TimeProvider.System.GetUtcNow();
            // A dispute opened 10 days ago: its statement window has long ended
            var start =
                completedDaysAgo is { } days ? now.AddDays(-days)
                : disputedLongAgo ? now.AddDays(-10)
                : now;
            Case = ReviewCase
                .Request(
                    Client,
                    "client@caps.test",
                    Guid.NewGuid(),
                    Guid.NewGuid(),
                    Offers.Sample(ExpertProfile, Expert),
                    "Check my CIT return",
                    null,
                    ReviewCase.ContractVersion,
                    start,
                    dossier
                )
                .Case;
            Case.ConfirmPayment(start);
            Case.Accept(ExpertProfile, Expert, start);
            if (completedDaysAgo is not null)
            {
                Case.Deliver(
                    ExpertProfile,
                    Expert,
                    ReviewCase.Verified,
                    "Done",
                    null,
                    ["Article 9, CIT Law"],
                    true,
                    start.AddHours(1)
                );
                Case.Confirm(Client, start.AddHours(2));
            }
            else if (disputedLongAgo)
            {
                Case.Deliver(
                    ExpertProfile,
                    Expert,
                    ReviewCase.Verified,
                    "Done",
                    null,
                    ["Article 9, CIT Law"],
                    true,
                    start.AddHours(1)
                );
                (Dispute, _) = Case.OpenDispute(
                    Client,
                    ReviewDispute.SeriousBreach,
                    "The VAT part is missing",
                    start.AddHours(2)
                );
            }
            else
            {
                // The client uploads only while the expert waits for more information
                Case.RequestInformation(ExpertProfile, Expert, "Send the ledger", start);
            }
            Cases = new FakeCases(Case);
            Attachments = new FakeAttachments();
            // Distinct files from the client, so only the client's limit applies
            for (var i = 0; i < existing; i++)
            {
                Attachments.Stored.Add(
                    Case.AddAttachment(
                        Client,
                        $"old-{i}.pdf",
                        [.. Pdf, (byte)i],
                        Attachments.Stored,
                        now
                    )
                );
            }
            UnitOfWork = new FakeUnitOfWork(saveFails);
        }

        public ReviewCase Case { get; }
        public ReviewDispute? Dispute { get; }
        public FakeCases Cases { get; }
        public FakeAttachments Attachments { get; }
        public FakeStorage Storage { get; } = new();
        public FakeEvidence Evidence { get; } = new();
        public FakeUnitOfWork UnitOfWork { get; }

        /// <summary>The client presses send, so the answer's files stop being drafts.</summary>
        public void SendAnswer() =>
            Case.ProvideInformation(
                Case.InfoRequests.Single(x => x.Status == InfoRequest.Open),
                Client,
                "Sent",
                DateTimeOffset.UtcNow
            );

        public Task<AttachmentResponse> Upload(Guid userId) =>
            new AddAttachmentHandler(
                Cases,
                Attachments,
                new FakeDisputes(Dispute),
                new CaseDetailsTests.FakeInfoRequests(Case.InfoRequests.LastOrDefault()),
                Storage,
                UnitOfWork,
                TimeProvider.System
            ).HandleAsync(new(userId, Case.Id, "tax.pdf", Pdf), default);

        // The client's uploaded file as the case's source version; returns its storage key
        public string UploadedSource(string content)
        {
            var key = $"documents/{Case.DocumentId}/{Case.SourceVersionId}";
            Attachments.Versions.Add(
                new DocumentVersion
                {
                    Id = Case.SourceVersionId,
                    DocumentId = Case.DocumentId,
                    VersionNo = 1,
                    FileUrl = key,
                    Content = content,
                }
            );
            Storage.Files[key] = Pdf;
            return key;
        }
    }

    private sealed class FakeStorage : IObjectStorage
    {
        public Dictionary<string, byte[]> Files { get; } = [];
        public List<string> Deleted { get; } = [];

        public Task PutAsync(string key, byte[] content, string contentType, CancellationToken ct)
        {
            Files[key] = content;
            return Task.CompletedTask;
        }

        public Task<Stream> OpenAsync(string key, CancellationToken ct) =>
            Task.FromResult<Stream>(new MemoryStream(Files[key]));

        public Task DeleteQuietlyAsync(string key)
        {
            Files.Remove(key);
            Deleted.Add(key);
            return Task.CompletedTask;
        }
    }

    private sealed class FakeAttachments : IReviewAttachmentRepository
    {
        public List<ReviewAttachment> Stored { get; } = [];

        public Task<IReadOnlyList<ReviewAttachment>> ListAsync(
            Guid reviewCaseId,
            CancellationToken ct
        ) =>
            Task.FromResult<IReadOnlyList<ReviewAttachment>>(
                Stored.Where(x => x.ReviewCaseId == reviewCaseId).ToList()
            );

        public Task<ReviewAttachment?> FindAsync(
            Guid reviewCaseId,
            Guid attachmentId,
            CancellationToken ct
        ) =>
            Task.FromResult(
                Stored.SingleOrDefault(x => x.Id == attachmentId && x.ReviewCaseId == reviewCaseId)
            );

        public void Add(ReviewAttachment attachment) => Stored.Add(attachment);

        public void Remove(ReviewAttachment attachment) => Stored.Remove(attachment);

        public List<DocumentVersion> Versions { get; } = [];

        public Task<DocumentVersion?> FindSourceAsync(Guid versionId, CancellationToken ct) =>
            Task.FromResult(Versions.SingleOrDefault(x => x.Id == versionId));
    }

    private sealed class FakeUnitOfWork(bool saveFails) : IUnitOfWork, ITransaction
    {
        public bool Committed { get; private set; }

        public Task<ITransaction> BeginTransactionAsync(CancellationToken ct) =>
            Task.FromResult<ITransaction>(this);

        public Task SaveChangesAsync(CancellationToken ct) =>
            saveFails ? throw new InvalidOperationException("Database down") : Task.CompletedTask;

        public Task CommitAsync(CancellationToken ct)
        {
            Committed = true;
            return Task.CompletedTask;
        }

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }

    // The case's dispute, if the run opened one
    private sealed class FakeDisputes(ReviewDispute? dispute) : IReviewDisputeRepository
    {
        public Task<ReviewDispute?> FindByCaseAsync(Guid reviewCaseId, CancellationToken ct) =>
            Task.FromResult(dispute);

        public void Add(ReviewDispute dispute) => throw new NotSupportedException();

        public Task<IReadOnlyList<(ReviewDispute Dispute, ReviewCase Case)>> ListAsync(
            bool open,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }

    private sealed class FakeCases(ReviewCase reviewCase) : IReviewCaseRepository
    {
        public Task<DateTimeOffset?> FindLastStatusAtAsync(
            Guid reviewCaseId,
            CancellationToken ct
        ) => Task.FromResult(reviewCase.Id == reviewCaseId ? reviewCase.CompletedAt : null);

        public Task<ReviewCase?> FindForUpdateAsync(Guid reviewCaseId, CancellationToken ct) =>
            Task.FromResult<ReviewCase?>(reviewCase.Id == reviewCaseId ? reviewCase : null);

        public Task<ReviewCase?> FindAsync(Guid reviewCaseId, CancellationToken ct) =>
            FindForUpdateAsync(reviewCaseId, ct);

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
