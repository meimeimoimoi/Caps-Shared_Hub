using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.DTOs.Responses;
using Caps.Billing.Application.Features.Payouts;
using Caps.Billing.Domain;
using Caps.Common.Domain;

namespace Caps.Billing.UnitTests;

public sealed class ListPayoutsTests
{
    [Theory]
    [InlineData("amount", false, "amount")]
    [InlineData("amount", true, "amount")]
    [InlineData("createdAt", false, "createdAt")]
    public async Task Sorting_is_applied_to_the_repository_before_paging(
        string? requested,
        bool descending,
        string expected
    )
    {
        var repository = new Payouts();
        var page = await new ListPayoutsHandler(repository, WorkCalendar.WeekendsOnly).HandleAsync(
            new(" pending ", 3, 10, requested, descending),
            CancellationToken.None
        );

        Assert.Equal("PENDING", repository.Filter!.Status);
        Assert.Equal(20, repository.Skip);
        Assert.Equal(10, repository.Take);
        Assert.Equal(expected, repository.SortBy);
        Assert.Equal(descending, repository.Descending);
        Assert.Equal(25, page.Total);
    }

    // The deadline needs the working-day calendar: every match is loaded, ordered, then paged here
    [Theory]
    [InlineData("unsupported")]
    [InlineData(null)]
    public async Task By_deadline_the_earliest_sendable_order_comes_first(string? requested)
    {
        var now = new DateTimeOffset(2026, 12, 3, 9, 0, 0, TimeSpan.FromHours(7));
        var lateExpert = Order(now.AddDays(-1), refund: false); // sendable from now + 6 days
        var refund = Order(now, refund: true); // a client's refund: sendable at once
        var oldExpert = Order(now.AddDays(-10), refund: false); // sendable since 3 days ago
        var repository = new Payouts([lateExpert, refund, oldExpert]);

        var page = await new ListPayoutsHandler(repository, WorkCalendar.WeekendsOnly).HandleAsync(
            new(null, 1, 2, requested),
            CancellationToken.None
        );

        Assert.Equal(0, repository.Skip);
        Assert.Equal(int.MaxValue, repository.Take);
        Assert.Equal([oldExpert.Id.ToString(), refund.Id.ToString()], page.Items.Select(x => x.Id));
    }

    private static PayoutTransaction Order(DateTimeOffset createdAt, bool refund)
    {
        var escrow = Escrow.Hold(Guid.NewGuid(), Guid.NewGuid(), 100_000, createdAt);
        return refund
            ? PayoutTransaction.ToClient(
                Settlement.ForRefund(escrow, createdAt),
                escrow.UserId,
                null,
                createdAt
            )
            : PayoutTransaction.ToExpert(
                Settlement.ForRelease(escrow, 10, createdAt),
                Guid.NewGuid(),
                null,
                null,
                createdAt
            );
    }

    // Advisor 2026-11-28: staff filter payouts by status, expert, time and amount
    [Fact]
    public async Task Every_filter_reaches_the_repository()
    {
        var repository = new Payouts();
        var expert = Guid.NewGuid();
        var from = new DateTimeOffset(2026, 11, 1, 0, 0, 0, TimeSpan.FromHours(7));
        var to = from.AddMonths(1);

        await new ListPayoutsHandler(repository, WorkCalendar.WeekendsOnly).HandleAsync(
            new(null, 1, 20, null, true, expert, from, to, 100_000, 5_000_000),
            CancellationToken.None
        );

        Assert.Equal(
            new PayoutFilter(null, expert, from, to, 100_000, 5_000_000),
            repository.Filter
        );
        // Npgsql refuses a non-UTC offset for timestamptz, so the handler converts the Vietnam days
        Assert.Equal(TimeSpan.Zero, repository.Filter!.From!.Value.Offset);
        Assert.Equal(TimeSpan.Zero, repository.Filter.To!.Value.Offset);
    }

    [Fact]
    public async Task An_expert_sees_only_their_own_payouts_newest_first_with_totals()
    {
        var repository = new Payouts();
        var expert = Guid.NewGuid();

        var page = await new ListMyPayoutsHandler(
            repository,
            WorkCalendar.WeekendsOnly
        ).HandleAsync(new(expert, 2, 10), CancellationToken.None);

        Assert.Equal(new PayoutFilter(null, expert), repository.Filter);
        Assert.Equal(10, repository.Skip);
        Assert.Equal("createdAt", repository.SortBy);
        Assert.True(repository.Descending);
        Assert.Equal(25, page.Total);
        Assert.Equal(3_000_000, page.PaidAmount);
        // PENDING, PROCESSING and FAILED are all money the expert has not received yet
        Assert.Equal(1_700_000, page.UnsentAmount);
    }

    [Theory]
    [InlineData("amount", false, "amount")]
    [InlineData("amount", true, "amount")]
    [InlineData("createdAt", false, "createdAt")]
    [InlineData("unknown", false, "createdAt")]
    public async Task Expert_sort_is_applied_by_repository_before_paging(
        string key,
        bool descending,
        string expectedKey
    )
    {
        var repository = new Payouts();
        var expert = Guid.NewGuid();
        await new ListMyPayoutsHandler(repository, WorkCalendar.WeekendsOnly).HandleAsync(
            new(expert, 3, 10, key, descending),
            CancellationToken.None
        );
        Assert.Equal(new PayoutFilter(null, expert), repository.Filter);
        Assert.Equal(expectedKey, repository.SortBy);
        Assert.Equal(descending, repository.Descending);
        Assert.Equal(20, repository.Skip);
        Assert.Equal(10, repository.Take);
    }

    [Fact]
    public async Task An_oversized_page_is_rejected()
    {
        await Assert.ThrowsAnyAsync<Exception>(() =>
            new ListMyPayoutsHandler(new Payouts(), WorkCalendar.WeekendsOnly).HandleAsync(
                new(Guid.NewGuid(), 1, 101),
                CancellationToken.None
            )
        );
    }

    private sealed class Payouts(IReadOnlyList<PayoutTransaction>? rows = null) : IPayoutRepository
    {
        void IPayoutRepository.Add(PayoutTransaction payout) => throw new NotSupportedException();

        public PayoutFilter? Filter { get; private set; }
        public int Skip { get; private set; }
        public int Take { get; private set; }
        public string? SortBy { get; private set; }
        public bool Descending { get; private set; }

        public Task<IReadOnlyList<PayoutTransaction>> ListAsync(
            PayoutFilter filter,
            int skip,
            int take,
            CancellationToken ct,
            string sortBy = "due",
            bool descending = true
        )
        {
            Filter = filter;
            Skip = skip;
            Take = take;
            SortBy = sortBy;
            Descending = descending;
            return Task.FromResult(rows ?? []);
        }

        public Task<IReadOnlyList<PayoutTransaction>> ListUnsentAsync(CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<PayoutTransaction>> ListUnsentForAsync(
            Guid recipientUserId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<PayoutRecipientResponse>> ListRecipientsAsync(
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<Guid>> ListUnsentIdsForAsync(
            Guid recipientUserId,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<int> CountAsync(PayoutFilter filter, CancellationToken ct) =>
            Task.FromResult(25);

        public Task<IReadOnlyDictionary<string, long>> SumByStatusForAsync(
            Guid recipientUserId,
            CancellationToken ct
        ) =>
            Task.FromResult<IReadOnlyDictionary<string, long>>(
                new Dictionary<string, long>
                {
                    ["SUCCEEDED"] = 3_000_000,
                    ["PENDING"] = 1_000_000,
                    ["PROCESSING"] = 500_000,
                    ["FAILED"] = 200_000,
                }
            );

        public Task<PayoutTransaction?> LockAsync(Guid id, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<PayoutTransaction?> GetAsync(Guid id, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<bool> ProviderRefExistsAsync(string providerRef, CancellationToken ct) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<PayoutTransaction>> ListPaidAsync(
            DateTimeOffset from,
            DateTimeOffset to,
            CancellationToken ct
        ) => throw new NotSupportedException();
    }
}
