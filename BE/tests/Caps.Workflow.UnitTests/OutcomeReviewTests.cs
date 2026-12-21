using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.DTOs.Responses;
using Caps.Workflow.Application.Features.OutcomeReviews;
using Caps.Workflow.Domain;
using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.UnitTests;

/// <summary>A person has the last word on the money of a case that a deadline or an account lock stopped (2026-12-21).</summary>
public sealed class OutcomeReviewTests
{
    // A Tuesday
    private static readonly DateTimeOffset Now = new(2026, 12, 15, 2, 0, 0, TimeSpan.Zero);
    private static readonly Guid Profile = Guid.NewGuid();
    private static readonly Guid Expert = Guid.NewGuid();
    private static readonly Guid Client = Guid.NewGuid();
    private static readonly Guid Admin = Guid.NewGuid();

    private static ReviewCase Paid()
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
        return reviewCase;
    }

    private static ReviewCase Accepted()
    {
        var reviewCase = Paid();
        reviewCase.Accept(Profile, Expert, Now);
        return reviewCase;
    }

    private static ReviewCase Delivered()
    {
        var reviewCase = Accepted();
        reviewCase.Deliver(
            Profile,
            Expert,
            ReviewCase.Verified,
            "Result",
            null,
            ["Article 9, CIT Law"],
            true,
            Now
        );
        return reviewCase;
    }

    private static ReviewCase ClientSilent()
    {
        var reviewCase = Accepted();
        var question = reviewCase.RequestInformation(Profile, Expert, "Ledger?", Now).Request;
        reviewCase.TerminateForNoResponse(question, Now.AddDays(10));
        return reviewCase;
    }

    private static ReviewCase NotDelivered()
    {
        var reviewCase = Accepted();
        reviewCase.ExpireIfOverdue(Now.AddDays(30));
        return reviewCase;
    }

    [Fact]
    public void The_client_has_7_days_after_losing_by_silence()
    {
        var silent = ClientSilent();
        var confirmed = Delivered();
        confirmed.ExpireIfOverdue(Now.AddDays(30));
        Assert.Equal(ReviewCaseStatus.AutoConfirmed, confirmed.Status);

        foreach (var reviewCase in new[] { silent, confirmed })
        {
            Assert.Equal(reviewCase.UpdatedAt.AddDays(7), reviewCase.OutcomeReviewUntil(Client));
            Assert.Null(reviewCase.OutcomeReviewUntil(Expert));
            Assert.Null(reviewCase.RefundFrom());
        }
        Assert.Equal(
            "CASE_DEADLINE_PASSED",
            Errors.CodeOf(() =>
                silent.RequestOutcomeReview(Client, "Ill", null, silent.UpdatedAt.AddDays(7))
            )
        );
        Assert.Equal(
            "TEXT_REQUIRED",
            Errors.CodeOf(() =>
                silent.RequestOutcomeReview(Client, " ", null, silent.UpdatedAt.AddDays(1))
            )
        );
    }

    [Fact]
    public void The_expert_has_1_working_day_after_a_missed_delivery_and_the_refund_waits_that_long()
    {
        var reviewCase = NotDelivered();

        var until = WorkCalendar.WeekendsOnly.AddWorkingDays(reviewCase.UpdatedAt, 1);
        Assert.Equal(until, reviewCase.OutcomeReviewUntil(Expert));
        Assert.Equal(until, reviewCase.RefundFrom());
        Assert.Null(reviewCase.OutcomeReviewUntil(Client));
    }

    [Fact]
    public void An_outcome_a_party_chose_themselves_cannot_be_contested()
    {
        var reviewCase = Delivered();
        Assert.Null(reviewCase.OutcomeReviewUntil(Client));

        reviewCase.Confirm(Client, Now);

        Assert.Null(reviewCase.OutcomeReviewUntil(Client));
        Assert.Null(reviewCase.OutcomeReviewUntil(Expert));
        Assert.Equal(
            "REVIEW_CASE_NOT_FOUND",
            Errors.CodeOf(() => reviewCase.RequestOutcomeReview(Admin, "Why?", null, Now))
        );
    }

    [Theory]
    [InlineData(ReviewCase.OnTimeSplit)]
    [InlineData(ReviewCase.LateSplit)]
    [InlineData(ReviewCase.UpheldSplit)]
    [InlineData(ReviewCase.NoDeliverySplit)]
    public void Every_row_shares_out_exactly_the_fee(string row)
    {
        var reviewCase = ClientSilent();

        var split = reviewCase.SplitOf(row);

        Assert.Equal(reviewCase.Fee, split.ClientRefund + split.PlatformFee + split.ExpertAmount);
        Assert.True(split is { ClientRefund: >= 0, PlatformFee: >= 0, ExpertAmount: >= 0 });
    }

    [Fact]
    public async Task Asking_stops_the_money_and_the_admins_other_row_becomes_the_split()
    {
        var reviewCase = ClientSilent();
        var before = reviewCase.Settle();
        var run = new Run(reviewCase, reviewCase.UpdatedAt.AddDays(1));

        var asked = await run.AskAsync(Client, "I was in hospital");

        Assert.Equal((OutcomeReview.Open, true), (asked.Status, asked.ByClient));
        Assert.Equal(["stop"], run.Billing);
        Assert.Equal("OUTCOME_REVIEW_EXISTS", (await FailAsync(run.AskAsync(Client, "Again"))));

        // The current split under another name, an unknown row, no reason or an admin who is a party: refused
        var same = ReviewCase.SplitRows.FirstOrDefault(x => reviewCase.SplitOf(x) == before);
        if (same is not null)
        {
            Assert.Equal("OUTCOME_SPLIT_INVALID", await FailAsync(run.DecideAsync(same)));
        }
        Assert.Equal("OUTCOME_SPLIT_INVALID", await FailAsync(run.DecideAsync("HALF")));
        Assert.Equal(
            "TEXT_REQUIRED",
            await FailAsync(run.DecideAsync(ReviewCase.NoDeliverySplit, note: " "))
        );
        Assert.Equal(
            "ADMIN_IS_PARTY",
            await FailAsync(run.DecideAsync(ReviewCase.NoDeliverySplit, by: Expert))
        );
        Assert.Equal(before, reviewCase.Settle());

        var decided = await run.DecideAsync(ReviewCase.NoDeliverySplit);

        Assert.Equal(OutcomeReview.Changed, decided.Review.Status);
        Assert.Equal(reviewCase.SplitOf(ReviewCase.NoDeliverySplit), reviewCase.Settle());
        Assert.Equal(reviewCase.Settle(), run.Decided);
        Assert.Equal(ReviewCaseStatus.Terminated, reviewCase.Status);
        Assert.Equal("OUTCOME_REVIEW_CLOSED", await FailAsync(run.DecideAsync(null)));
        Assert.Empty(run.Events.Violations);
    }

    [Fact]
    public async Task Keeping_the_outcome_gives_the_same_split_back()
    {
        var reviewCase = NotDelivered();
        var before = reviewCase.Settle();
        var run = new Run(reviewCase, reviewCase.UpdatedAt.AddMinutes(5));
        var asked = await run.AskAsync(Expert, "The platform was down");
        Assert.False(asked.ByClient);

        var decided = await run.DecideAsync(null);

        Assert.Equal(OutcomeReview.Kept, decided.Review.Status);
        Assert.Equal(before, run.Decided);
        Assert.Equal("CURRENT", decided.Splits[0].Row);
        Assert.DoesNotContain(decided.Splits, x => x.Row == ReviewCase.NoDeliverySplit);
    }

    [Fact]
    public async Task A_failed_call_to_billing_records_nothing()
    {
        var reviewCase = ClientSilent();
        var run = new Run(reviewCase, reviewCase.UpdatedAt.AddDays(1), billingDown: true);

        Assert.Equal("SERVICE_LINK_UNAVAILABLE", await FailAsync(run.AskAsync(Client, "Ill")));

        Assert.False(run.Committed);
        Assert.Empty(run.Events.StatusChanges);
    }

    [Fact]
    public void Only_the_report_of_a_locked_expert_closes_a_running_case()
    {
        foreach (var running in new[] { Paid(), Accepted() })
        {
            var byClient = running.ReportExpert(
                Client,
                "He asks for cash outside the platform",
                Now
            );
            Assert.False(running.RefundableBy(byClient));
            Assert.Equal(
                "CASE_STATUS_INVALID",
                Errors.CodeOf(() => running.CloseForLockedExpert(byClient, Admin, Now))
            );

            var report = running.ReportLockedExpert(Admin, Now);
            var closed = running.CloseForLockedExpert(report, Admin, Now);

            Assert.Equal(ReviewCaseStatus.ExpertDeclined, running.Status);
            Assert.Equal(new ReviewSettlement(running.Fee, 0, 0), running.Outcome());
            // The lock is the sanction; the case adds no points
            Assert.Null(running.ViolationOf(closed));
        }

        // Once delivered the client has a result to accept or contest
        var delivered = Delivered();
        Assert.False(delivered.RefundableBy(delivered.ReportLockedExpert(Admin, Now)));
    }

    private static async Task<string> FailAsync(Task task) =>
        (await Assert.ThrowsAsync<AppException>(() => task)).Code;

    private sealed class Run(ReviewCase reviewCase, DateTimeOffset now, bool billingDown = false)
        : TimeProvider,
            IReviewCaseRepository,
            IOutcomeReviewRepository,
            IReviewedEscrows,
            IUnitOfWork,
            ITransaction
    {
        private OutcomeReview? review;

        public RecordedEvents Events { get; } = new();
        public List<string> Billing { get; } = [];
        public ReviewSettlement? Decided { get; private set; }
        public bool Committed { get; private set; }

        public Task<OutcomeReviewResponse> AskAsync(Guid by, string reason) =>
            new RequestOutcomeReviewHandler(this, this, this, Events, this, this).HandleAsync(
                new(by, reviewCase.Id, reason),
                default
            );

        public Task<AdminOutcomeReviewResponse> DecideAsync(
            string? row,
            string note = "Checked the history",
            Guid? by = null
        ) =>
            new DecideOutcomeReviewHandler(this, this, this, Events, this, this).HandleAsync(
                new(by ?? Admin, reviewCase.Id, row, note),
                default
            );

        public override DateTimeOffset GetUtcNow() => now;

        public Task StartReviewAsync(Guid reviewCaseId, CancellationToken ct)
        {
            if (billingDown)
            {
                throw WorkflowErrors.ServiceLinkUnavailable("billing");
            }
            Billing.Add("stop");
            return Task.CompletedTask;
        }

        public Task EndReviewAsync(ReviewCase settled, CancellationToken ct)
        {
            Decided = settled.Settle();
            return Task.CompletedTask;
        }

        public Task<OutcomeReview?> FindByCaseAsync(Guid reviewCaseId, CancellationToken ct) =>
            Task.FromResult(review);

        public void Add(OutcomeReview added) => review = added;

        public Task<ReviewCase?> FindForUpdateAsync(Guid reviewCaseId, CancellationToken ct) =>
            Task.FromResult<ReviewCase?>(reviewCase);

        public void AddHistory(ReviewStatusHistory history) { }

        public Task<ITransaction> BeginTransactionAsync(CancellationToken ct) =>
            Task.FromResult<ITransaction>(this);

        public Task SaveChangesAsync(CancellationToken ct) => Task.CompletedTask;

        public Task CommitAsync(CancellationToken ct)
        {
            Committed = true;
            return Task.CompletedTask;
        }

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;

        public Task<IReadOnlyList<(OutcomeReview Review, ReviewCase Case)>> ListAsync(
            bool open,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<DateTimeOffset?> FindLastStatusAtAsync(Guid id, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<ReviewCase?> FindAsync(Guid reviewCaseId, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<Guid>> ListPendingIdsAsync(
            Guid expertUserId,
            string? serviceCode,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<ReviewCase>> ListForUserAsync(
            Guid userId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public void Add(ReviewCase added) => throw new NotSupportedException();
    }
}
