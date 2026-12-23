using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Common;
using Caps.Workflow.Application.Features.ReviewCases;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.UnitTests;

public sealed class SettleRevokedFieldTests
{
    private static readonly Guid Client = Guid.NewGuid();
    private static readonly Guid ExpertProfile = Guid.NewGuid();
    private static readonly Guid Expert = Guid.NewGuid();
    private static readonly DateTimeOffset Now = TimeProvider.System.GetUtcNow();

    // The expert keeps only CORPORATE_INCOME_TAX after TAX_FINALIZATION is taken back
    private const string Revoked = "TAX_FINALIZATION";
    private static readonly string[] Remaining = ["CORPORATE_INCOME_TAX"];

    private static readonly Template Lost = Type(
        "LOST",
        "TAX_FINALIZATION",
        "CORPORATE_ACCOUNTING"
    );
    private static readonly Template StillCovered = Type(
        "COVERED",
        "TAX_FINALIZATION",
        "CORPORATE_INCOME_TAX"
    );

    // Its fields changed after booking: the expert lost it before, not because of this revocation
    private static readonly Template NeverNeeded = Type("OTHER", "CORPORATE_ACCOUNTING");

    [Fact]
    public async Task Refunds_waiting_requests_and_tells_running_clients_once()
    {
        var waiting = Paid(Lost);
        var running = Paid(Lost);
        running.Accept(ExpertProfile, Expert, Now);
        var covered = Paid(StillCovered);
        var unrelated = Paid(NeverNeeded);
        var escrows = new FakeEscrows();
        var events = new RecordedEvents();
        var evidence = new FakeEvidence();
        var handler = Handler(escrows, events, evidence, waiting, running, covered, unrelated);

        await handler.HandleAsync(new(Expert, Revoked, Remaining), default);

        Assert.Equal([waiting.Id], escrows.Refunded);
        Assert.Equal(ReviewCaseStatus.ExpertDeclined, waiting.Status);
        Assert.Equal(ReviewCase.FieldRevoked, waiting.DeclineReason);
        // The running case goes on; only its client hears that they may stop it
        Assert.Equal(ReviewCaseStatus.InReview, running.Status);
        Assert.Equal(
            [ReviewCaseStatus.ExpertDeclined, ReviewCase.FieldRevoked],
            events.StatusChanges.Order()
        );
        Assert.Equal(ReviewCaseStatus.PendingExpertResponse, covered.Status);
        Assert.Equal(ReviewCaseStatus.PendingExpertResponse, unrelated.Status);

        // A redelivered event refunds nothing twice and tells the client once
        await handler.HandleAsync(new(Expert, Revoked, Remaining), default);

        Assert.Equal([waiting.Id], escrows.Refunded);
        Assert.Single(events.StatusChanges, ReviewCase.FieldRevoked);
    }

    private static Template Type(string code, params string[] fields)
    {
        var template = Template.Create(code, code, null, Now);
        template.SetExpertFields(fields);
        return template;
    }

    private static ReviewCase Paid(Template type)
    {
        var reviewCase = ReviewCase
            .Request(
                Client,
                "client@caps.test",
                Guid.NewGuid(),
                Guid.NewGuid(),
                Offers.Sample(ExpertProfile, Expert) with
                {
                    DocumentType = type.Code,
                },
                "Check my return",
                null,
                ReviewCase.ContractVersion,
                Now
            )
            .Case;
        reviewCase.ConfirmPayment(Now);
        return reviewCase;
    }

    private static SettleRevokedFieldHandler Handler(
        FakeEscrows escrows,
        RecordedEvents events,
        FakeEvidence evidence,
        params ReviewCase[] cases
    )
    {
        var fakeCases = new FakeCases(cases, evidence);
        var unitOfWork = new FakeUnitOfWork();
        return new(
            new FakeStuck(cases),
            new AdminTemplateQueryTests.FakeTemplates(Lost, StillCovered, NeverNeeded),
            fakeCases,
            evidence,
            new WaitingRequestRefunds(fakeCases, escrows, events, unitOfWork, TimeProvider.System),
            events,
            unitOfWork,
            TimeProvider.System
        );
    }

    private sealed class FakeStuck(ReviewCase[] cases) : IExpertReportRepository
    {
        public Task<IReadOnlyList<ReviewCase>> ListStuckAsync(
            Guid expertUserId,
            CancellationToken ct
        ) =>
            Task.FromResult<IReadOnlyList<ReviewCase>>(
                cases
                    .Where(x =>
                        x.ExpertUserId == expertUserId
                        && ReviewCase.StuckWhenExpertLocked.Contains(x.Status)
                    )
                    .ToList()
            );

        public Task<ExpertReport?> FindAsync(
            Guid reviewCaseId,
            Guid reportId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<bool> ExistsAsync(
            Guid reviewCaseId,
            Guid reporterUserId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<(ExpertReport Report, ReviewCase Case)>> ListAsync(
            bool open,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public void Add(ExpertReport report) => throw new NotSupportedException();

        public Task<int> CountReturnsAsync(
            Guid expertUserId,
            DateTimeOffset since,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<Guid>> ListEasyPaidAsync(
            Guid expertUserId,
            string kind,
            DateTimeOffset since,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }

    private sealed class FakeEscrows : IEscrows
    {
        public List<Guid> Refunded { get; } = [];

        public Task HoldAsync(Guid userId, Guid reviewCaseId, long amount, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task RefundAsync(Guid reviewCaseId, CancellationToken ct)
        {
            Refunded.Add(reviewCaseId);
            return Task.CompletedTask;
        }

        public Task ReleaseAsync(
            Guid reviewCaseId,
            Guid expertUserId,
            string? expertEmail,
            ReviewSettlement settlement,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }

    private sealed class FakeUnitOfWork : IUnitOfWork, ITransaction
    {
        public Task<ITransaction> BeginTransactionAsync(CancellationToken ct) =>
            Task.FromResult<ITransaction>(this);

        public Task SaveChangesAsync(CancellationToken ct) => Task.CompletedTask;

        public Task CommitAsync(CancellationToken ct) => Task.CompletedTask;

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }

    // Saved steps land in the evidence fake, so a second run sees the step it recorded
    private sealed class FakeCases(ReviewCase[] cases, FakeEvidence evidence)
        : IReviewCaseRepository
    {
        public Task<DateTimeOffset?> FindLastStatusAtAsync(
            Guid reviewCaseId,
            CancellationToken ct
        ) => Task.FromResult<DateTimeOffset?>(null);

        public Task<ReviewCase?> FindForUpdateAsync(Guid reviewCaseId, CancellationToken ct) =>
            Task.FromResult(cases.SingleOrDefault(x => x.Id == reviewCaseId));

        public Task<IReadOnlyList<Guid>> ListPendingIdsAsync(
            Guid expertUserId,
            string? serviceCode,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public void AddHistory(ReviewStatusHistory history) => evidence.Steps.Add(history);

        public void Add(ReviewCase reviewCase) => throw new NotSupportedException();

        public Task<ReviewCase?> FindAsync(Guid reviewCaseId, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<ReviewCase>> ListForUserAsync(
            Guid userId,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }
}
