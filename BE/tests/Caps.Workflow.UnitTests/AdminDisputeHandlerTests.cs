using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.Attachments;
using Caps.Workflow.Application.Features.Disputes;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.UnitTests;

public sealed class AdminDisputeHandlerTests
{
    private static readonly DateTimeOffset T0 = new(2026, 10, 30, 8, 0, 0, TimeSpan.Zero);
    private static readonly Guid Client = Guid.NewGuid();
    private static readonly Guid ExpertProfile = Guid.NewGuid();
    private static readonly Guid Expert = Guid.NewGuid();
    private static readonly Guid Admin = Guid.NewGuid();

    [Fact]
    public async Task The_decision_settles_by_the_admin_refund_before_saving()
    {
        var run = new Run();

        var response = await run.Resolve(50);

        Assert.Equal(ReviewDispute.Resolved, response.Status);
        Assert.Equal(ReviewCaseStatus.Resolved, run.Case.Status);
        Assert.Equal(Admin, run.Dispute.ResolvedBy);
        // Upheld: half back, the platform keeps the other half
        Assert.Equal(new ReviewSettlement(500_000, 500_000, 0), run.Escrows.Settlement);
        Assert.True(run.Escrows.SettledBeforeSave);
        Assert.Equal([(ExpertProfile, run.Case.Id)], run.Slots.Released);
        Assert.True(run.UnitOfWork.Committed);
    }

    [Fact]
    public async Task A_billing_failure_keeps_the_dispute_open()
    {
        var run = new Run(billingDown: true);

        var e = await Assert.ThrowsAsync<AppException>(() => run.Resolve(50));

        Assert.Equal("SERVICE_LINK_UNAVAILABLE", e.Code);
        Assert.False(run.UnitOfWork.Saved);
    }

    [Fact]
    public async Task The_admin_extends_once_and_both_parties_are_told()
    {
        var run = new Run();

        var response = await run.Extend(run.Case.Id, "Waiting for the client's VAT invoices");
        var e = await Assert.ThrowsAsync<AppException>(() =>
            run.Extend(run.Case.Id, "Waiting for the client's VAT invoices")
        );

        // Opened Friday: due Tuesday, extended to Thursday
        Assert.Equal(T0.AddHours(1).AddDays(6), response.DecideBy);
        Assert.Equal(Admin, run.Dispute.ExtendedBy);
        Assert.Equal("DISPUTE_ALREADY_EXTENDED", e.Code);
        Assert.Equal([run.Case.Id], run.Events.DisputesExtended);
        Assert.True(run.UnitOfWork.Saved);
    }

    [Fact]
    public async Task An_extension_without_a_reason_changes_nothing()
    {
        var run = new Run();
        var due = run.Dispute.DecideBy;

        var e = await Assert.ThrowsAsync<AppException>(() => run.Extend(run.Case.Id, "  "));

        Assert.Equal("DISPUTE_EXTENSION_REASON_REQUIRED", e.Code);
        Assert.Equal(due, run.Dispute.DecideBy);
        Assert.Empty(run.Events.DisputesExtended);
        Assert.False(run.UnitOfWork.Saved);
    }

    [Fact]
    public async Task Extending_an_unknown_case_is_not_found()
    {
        var run = new Run();

        var e = await Assert.ThrowsAsync<AppException>(() =>
            run.Extend(Guid.NewGuid(), "Waiting for the client's VAT invoices")
        );

        Assert.Equal("REVIEW_CASE_NOT_FOUND", e.Code);
    }

    [Fact]
    public async Task A_decided_dispute_leaves_the_queue_and_shows_among_the_closed()
    {
        var run = new Run();
        await run.Resolve(50);
        // Long past the decision window: a closed dispute is never flagged overdue
        var list = (bool closed) =>
            new ListOpenDisputesHandler(run.Disputes, new Clock(T0.AddDays(30))).HandleAsync(
                new(closed),
                default
            );

        Assert.Empty(await list(false));
        var item = Assert.Single(await list(true));
        Assert.Equal((ReviewDispute.Resolved, false), (item.Dispute.Status, item.Overdue));
    }

    // Opened Friday: 2 working days end on Tuesday, 96 hours later
    [Theory]
    [InlineData(95, false)]
    [InlineData(97, true)]
    public async Task The_queue_flags_disputes_past_their_decision_window(int hours, bool overdue)
    {
        var run = new Run();

        var queue = await new ListOpenDisputesHandler(
            run.Disputes,
            new Clock(T0.AddHours(1 + hours))
        ).HandleAsync(new(), default);

        var item = Assert.Single(queue);
        Assert.Equal(run.Case.Id.ToString(), item.ReviewCaseId);
        Assert.Null(item.RequesterEmail);
        Assert.Empty(item.ExpertProfileId);
        Assert.Empty(item.Dispute.Description);
        Assert.Equal(0, item.Fee);
        Assert.Equal(overdue, item.Overdue);
        Assert.Equal("OBLIGATION_NOT_MET", item.Dispute.Reason);
    }

    [Fact]
    public void An_original_requires_a_second_staff_member_and_expires_at_the_boundary()
    {
        var run = new Run();
        var second = Guid.NewGuid();
        var file = new DisputeFileAccess(run.Dispute.Id, run.Case.SourceVersionId);
        var other = new DisputeFileAccess(run.Dispute.Id, Guid.NewGuid());
        var request = file.Request(Admin, run.Dispute.FileAccessRevision!.Value, "CHECK_AMOUNT");

        Assert.False(file.CanOpen(Admin, run.Dispute, T0));
        Assert.Throws<AppException>(() => file.Approve(Admin, request, run.Dispute, T0));
        Assert.Throws<AppException>(() => file.Approve(second, Guid.NewGuid(), run.Dispute, T0));
        file.Approve(second, request, run.Dispute, T0);

        Assert.True(file.CanOpen(Admin, run.Dispute, T0.AddMinutes(15).AddTicks(-1)));
        Assert.False(file.CanOpen(Admin, run.Dispute, T0.AddMinutes(15)));
        Assert.False(file.CanOpen(second, run.Dispute, T0));
        Assert.False(other.CanOpen(Admin, run.Dispute, T0));
        Assert.Throws<AppException>(() => run.Dispute.ChangeAssignment(second, false));

        run.Dispute.ChangeAssignment(Admin, true);
        run.Dispute.ChangeAssignment(second, false);
        Assert.False(file.CanOpen(Admin, run.Dispute, T0));
        run.Dispute.ChangeAssignment(second, true);
        run.Dispute.ChangeAssignment(Admin, false);
        Assert.False(file.CanOpen(Admin, run.Dispute, T0));
    }

    [Fact]
    public void A_redacted_summary_cannot_carry_an_identity_number_or_arbitrary_text()
    {
        var run = new Run();
        var file = new DisputeFileAccess(run.Dispute.Id, run.Case.SourceVersionId);

        Assert.Throws<AppException>(() => file.SetPreview("name or source URL", null, null));
        Assert.Throws<AppException>(() => file.SetPreview("IDENTITY", 123_456_789_123, 1));
        Assert.Throws<AppException>(() => file.SetPreview("PAYROLL", 25_000, 0));
        file.SetPreview("PAYROLL", 25_000, 2);
        Assert.Equal(
            ("PAYROLL", 25_000L, 2),
            (file.PreviewKind, file.PreviewAmount, file.PreviewPage)
        );
    }

    [Fact]
    public async Task An_original_is_read_only_after_approval_and_stops_after_reassignment()
    {
        var run = new Run();
        var second = Guid.NewGuid();
        var version = new DocumentVersion { Id = run.Case.SourceVersionId, Content = "{}" };
        var access = new FakeDisputeFiles();
        var original = new OriginalSpy();
        var sut = new DisputeFiles(
            new FakeCases(run.Case),
            run.Disputes,
            new CaseDetailsTests.FakeSources(version),
            access,
            original,
            original,
            run.UnitOfWork,
            new Clock(T0.AddHours(5))
        );
        var ct = CancellationToken.None;
        var caseId = run.Case.Id;

        await sut.SavePreviewAsync(caseId, version.Id, Client, new("TAX", 25000, 2), ct);
        await Assert.ThrowsAsync<AppException>(() => sut.OpenAsync(caseId, null, Admin, ct));
        Assert.Equal(0, original.Count);
        var request = await sut.RequestAsync(caseId, version.Id, Admin, "CHECK_AMOUNT", ct);
        var forApprover = Assert.Single((await sut.ListAsync(caseId, second, ct)).Files);
        Assert.True(forApprover.CanApprove);
        Assert.Null(forApprover.Preview);
        await Assert.ThrowsAsync<AppException>(() =>
            sut.DecideAsync(caseId, version.Id, Admin, request, false, ct)
        );
        await sut.DecideAsync(caseId, version.Id, second, request, false, ct);
        original.Fail = true;
        await Assert.ThrowsAsync<IOException>(() => sut.OpenAsync(caseId, null, Admin, ct));
        Assert.Equal("ORIGINAL_READ_FAILED", access.Events[^1].Action);
        original.Fail = false;
        await using var bytes = (await sut.OpenAsync(caseId, null, Admin, ct)).Content;
        Assert.Equal(2, original.Count);
        await sut.ChangeAssignmentAsync(caseId, Admin, true, ct);
        await sut.ChangeAssignmentAsync(caseId, second, false, ct);
        await Assert.ThrowsAsync<AppException>(() => sut.OpenAsync(caseId, null, Admin, ct));
        Assert.Equal(2, original.Count);
        Assert.Equal(
            new[]
            {
                "SAVE_PREVIEW",
                "DENY_ORIGINAL",
                "REQUEST_ORIGINAL",
                "APPROVE_ORIGINAL",
                "ALLOW_ORIGINAL",
                "ORIGINAL_READ_FAILED",
                "ALLOW_ORIGINAL",
                "ORIGINAL_PREPARED",
                "RELEASE",
                "CLAIM",
                "DENY_ORIGINAL",
            },
            access.Events.Select(entry => entry.Action)
        );
    }

    private sealed class FakeDisputeFiles : IDisputeFileRepository
    {
        private readonly List<DisputeFileAccess> items = [];
        public List<DisputeFileEvent> Events { get; } = [];

        public Task<DisputeFileAccess?> FindAsync(
            Guid disputeId,
            Guid fileId,
            CancellationToken ct
        ) =>
            Task.FromResult(
                items.SingleOrDefault(x => x.DisputeId == disputeId && x.FileId == fileId)
            );

        public Task<DisputeFileAccess[]> ListAsync(Guid disputeId, CancellationToken ct) =>
            Task.FromResult(items.Where(x => x.DisputeId == disputeId).ToArray());

        public void Add(DisputeFileAccess access) => items.Add(access);

        public void Record(DisputeFileEvent entry) => Events.Add(entry);

        public void RecordAccess(
            Guid caseId,
            DisputeFileEvent entry,
            string? previewRevision = null,
            Guid? accessId = null
        ) => Record(entry);
    }

    private sealed class OriginalSpy
        : IQueryHandler<OpenSourceFileQuery, AttachmentFile>,
            IQueryHandler<OpenAttachmentQuery, AttachmentFile>
    {
        public int Count { get; private set; }
        public bool Fail { get; set; }

        public Task<AttachmentFile> HandleAsync(OpenSourceFileQuery query, CancellationToken ct)
        {
            Count++;
            if (Fail)
            {
                throw new IOException("Synthetic read failure");
            }
            return Task.FromResult(
                new AttachmentFile(new MemoryStream([1, 2, 3]), "application/pdf", "fake.pdf")
            );
        }

        public Task<AttachmentFile> HandleAsync(OpenAttachmentQuery query, CancellationToken ct) =>
            throw new NotSupportedException();
    }

    // Delivered at T0, disputed at T0 + 1h
    private sealed class Run
    {
        public Run(bool billingDown = false)
        {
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
                    T0.AddHours(-2)
                )
                .Case;
            Case.ConfirmPayment(T0.AddHours(-2));
            Case.Accept(ExpertProfile, Expert, T0.AddHours(-1));
            Case.Deliver(
                ExpertProfile,
                Expert,
                ReviewCase.Verified,
                "All good",
                null,
                ["Article 9, CIT Law"],
                true,
                T0
            );
            (Dispute, _) = Case.OpenDispute(
                Client,
                "OBLIGATION_NOT_MET",
                "Delivered late",
                T0.AddHours(1)
            );
            // The admin decides at T0 + 5h, inside the statement window: the expert has explained by then
            Case.AddExpertStatement(Dispute, ExpertProfile, "All parts delivered", T0.AddHours(2));
            Dispute.ChangeAssignment(Admin, false);
            Disputes = new FakeDisputes(Case, Dispute);
            Escrows = new FakeEscrows(UnitOfWork, billingDown);
        }

        public ReviewCase Case { get; }
        public ReviewDispute Dispute { get; }
        public FakeDisputes Disputes { get; }
        public FakeEscrows Escrows { get; }
        public FakeSlots Slots { get; } = new();
        public FakeUnitOfWork UnitOfWork { get; } = new();
        public RecordedEvents Events { get; } = new();

        public Task<DisputeResponse> Extend(Guid caseId, string? reason) =>
            new ExtendDisputeHandler(
                new FakeCases(Case),
                Disputes,
                Events,
                UnitOfWork,
                new Clock(T0.AddHours(5))
            ).HandleAsync(new(Admin, caseId, reason), default);

        public Task<DisputeResponse> Resolve(short pct) =>
            new ResolveDisputeHandler(
                new FakeCases(Case),
                Disputes,
                Escrows,
                Slots,
                new RecordedEvents(),
                UnitOfWork,
                new Clock(T0.AddHours(5))
            ).HandleAsync(new(Admin, Case.Id, pct, "Partly late"), default);
    }

    private sealed class Clock(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    private sealed class FakeDisputes(ReviewCase reviewCase, ReviewDispute dispute)
        : IReviewDisputeRepository
    {
        public Task<ReviewDispute?> FindByCaseAsync(Guid reviewCaseId, CancellationToken ct) =>
            Task.FromResult(dispute.ReviewCaseId == reviewCaseId ? dispute : null);

        public Task<IReadOnlyList<(ReviewDispute Dispute, ReviewCase Case)>> ListAsync(
            bool open,
            CancellationToken ct
        ) =>
            Task.FromResult<IReadOnlyList<(ReviewDispute, ReviewCase)>>(
                (dispute.Status == ReviewDispute.Open) == open ? [(dispute, reviewCase)] : []
            );

        public void Add(ReviewDispute dispute) => throw new NotSupportedException();
    }

    private sealed class FakeEscrows(FakeUnitOfWork unitOfWork, bool down) : IEscrows
    {
        public ReviewSettlement? Settlement { get; private set; }
        public bool SettledBeforeSave { get; private set; }

        public Task HoldAsync(Guid userId, Guid reviewCaseId, long amount, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task RefundAsync(Guid reviewCaseId, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task ReleaseAsync(
            Guid reviewCaseId,
            Guid expertUserId,
            string? expertEmail,
            ReviewSettlement settlement,
            CancellationToken ct
        )
        {
            if (down)
            {
                throw WorkflowErrors.ServiceLinkUnavailable("billing");
            }
            SettledBeforeSave = !unitOfWork.Saved;
            Settlement = settlement;
            return Task.CompletedTask;
        }
    }

    private sealed class FakeSlots : IExpertSlots
    {
        public List<(Guid, Guid)> Released { get; } = [];

        public Task<int> TakeAsync(Guid expertProfileId, Guid reviewCaseId, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task ReleaseAsync(Guid expertProfileId, Guid reviewCaseId, CancellationToken ct)
        {
            Released.Add((expertProfileId, reviewCaseId));
            return Task.CompletedTask;
        }
    }

    private sealed class FakeUnitOfWork : IUnitOfWork, ITransaction
    {
        public bool Saved { get; private set; }
        public bool Committed { get; private set; }

        public Task<ITransaction> BeginTransactionAsync(CancellationToken ct) =>
            Task.FromResult<ITransaction>(this);

        public Task SaveChangesAsync(CancellationToken ct)
        {
            Saved = true;
            return Task.CompletedTask;
        }

        public Task CommitAsync(CancellationToken ct)
        {
            Committed = true;
            return Task.CompletedTask;
        }

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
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
            Task.FromResult<ReviewCase?>(reviewCase.Id == reviewCaseId ? reviewCase : null);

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
