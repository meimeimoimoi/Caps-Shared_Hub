using Caps.Billing.Application.Abstractions;
using Caps.Billing.Application.DTOs.Responses;
using Caps.Billing.Application.Features.Stats;
using Caps.Common.Domain;

namespace Caps.Billing.UnitTests;

public sealed class ListRevenueTests
{
    private static RevenueCaseResponse Row(int day) =>
        new(
            Guid.NewGuid(),
            Guid.NewGuid(),
            new(2026, 12, day, 3, 0, 0, TimeSpan.Zero),
            1_000_000,
            100_000,
            630_000,
            270_000,
            "cit-review",
            "LATE_DELIVERY"
        );

    [Fact]
    public async Task A_page_reads_the_vietnam_days_and_points_to_the_next_page()
    {
        // One row more than a page: another page follows, starting after the page's last row
        var rows = Enumerable
            .Range(0, ListRevenueHandler.PageSize + 1)
            .Select(i => Row(28 - (i % 28)))
            .ToList();
        var reader = new Reader(rows);

        var page = await new ListRevenueHandler(reader).HandleAsync(
            new(new(2026, 12, 1), new(2026, 12, 31)),
            default
        );

        // 1/12 00:00 and 1/1 00:00 in Vietnam are 30/11 17:00 and 31/12 17:00 UTC
        Assert.Equal(new DateTimeOffset(2026, 11, 30, 17, 0, 0, TimeSpan.Zero), reader.Start);
        Assert.Equal(new DateTimeOffset(2026, 12, 31, 17, 0, 0, TimeSpan.Zero), reader.EndBefore);
        Assert.Equal(ListRevenueHandler.PageSize + 1, reader.Take);
        Assert.Null(reader.Before);
        Assert.Equal(ListRevenueHandler.PageSize, page.Items.Length);
        Assert.Equal(page.Items[^1].SettledAt, page.NextAt);
        Assert.Equal(page.Items[^1].Id, page.NextId);
    }

    [Fact]
    public async Task The_last_page_has_no_next_and_the_cursor_reaches_the_reader_in_utc()
    {
        var reader = new Reader([Row(2)]);
        var at = new DateTimeOffset(2026, 12, 5, 10, 0, 0, TimeSpan.FromHours(7));
        var id = Guid.NewGuid();

        var page = await new ListRevenueHandler(reader).HandleAsync(
            new(new(2026, 12, 1), new(2026, 12, 31), (at, id)),
            default
        );

        Assert.Equal((at, id), reader.Before);
        Assert.Equal(TimeSpan.Zero, reader.Before!.Value.At.Offset);
        Assert.Single(page.Items);
        Assert.Null(page.NextAt);
        Assert.Null(page.NextId);
    }

    [Fact]
    public async Task The_summary_adds_up_by_service()
    {
        var reader = new Reader([])
        {
            ByService =
            [
                new(null, 1, 1_000_000, 0, 0),
                new("cit-review", 2, 100_000, 1_260_000, 640_000),
            ],
            ByOutcome = [new("COMPLETED", 3, 1_100_000, 1_260_000, 640_000)],
        };

        var s = await new GetRevenueSummaryHandler(reader).HandleAsync(
            new(new(2026, 12, 1), new(2026, 12, 31)),
            default
        );

        Assert.Equal(3, s.Cases);
        Assert.Equal(s.UserRefund + s.ExpertPayout + s.PlatformFee, s.Paid);
        Assert.Equal(3_000_000, s.Paid);
        Assert.Equal(640_000, s.PlatformFee);
        // Largest revenue first; a fully refunded case still counts without revenue
        Assert.Equal(["cit-review", null], s.ByService.Select(x => x.Key));
    }

    [Theory]
    [InlineData("2026-12-02", "2026-12-01")]
    // 367 days counting both ends; 1/1 to 1/1 next year (366 days) is still allowed
    [InlineData("2026-01-01", "2027-01-02")]
    public async Task A_reversed_or_longer_than_a_year_range_is_refused(string from, string to)
    {
        var range = (DateOnly.Parse(from), DateOnly.Parse(to));
        var page = await Assert.ThrowsAsync<AppException>(() =>
            new ListRevenueHandler(new Reader([])).HandleAsync(
                new(range.Item1, range.Item2),
                default
            )
        );
        var summary = await Assert.ThrowsAsync<AppException>(() =>
            new GetRevenueSummaryHandler(new Reader([])).HandleAsync(
                new(range.Item1, range.Item2),
                default
            )
        );
        Assert.Equal("INVALID_DATE_RANGE", page.Code);
        Assert.Equal("INVALID_DATE_RANGE", summary.Code);
    }

    private sealed class Reader(IReadOnlyList<RevenueCaseResponse> rows) : IBillingStatsReader
    {
        public DateTimeOffset Start { get; private set; }
        public DateTimeOffset EndBefore { get; private set; }
        public (DateTimeOffset At, Guid Id)? Before { get; private set; }
        public int Take { get; private set; }
        public IReadOnlyList<RevenueGroupResponse> ByService { get; init; } = [];
        public IReadOnlyList<RevenueGroupResponse> ByOutcome { get; init; } = [];

        public Task<IReadOnlyList<RevenueCaseResponse>> ListRevenueAsync(
            DateTimeOffset start,
            DateTimeOffset endBefore,
            (DateTimeOffset At, Guid Id)? before,
            int take,
            string sortBy,
            bool descending,
            CancellationToken ct
        )
        {
            (Start, EndBefore, Before, Take) = (start, endBefore, before, take);
            return Task.FromResult(rows);
        }

        public Task<(
            IReadOnlyList<RevenueGroupResponse> ByService,
            IReadOnlyList<RevenueGroupResponse> ByOutcome
        )> SummarizeRevenueAsync(
            DateTimeOffset start,
            DateTimeOffset endBefore,
            CancellationToken ct
        ) => Task.FromResult((ByService, ByOutcome));

        public Task<IReadOnlyList<SettlementAmounts>> ListSettlementsAsync(
            DateTimeOffset start,
            DateTimeOffset endBefore,
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<StatusTotalResponse>> TotalEscrowsByStatusAsync(
            CancellationToken ct
        ) => throw new NotSupportedException();

        public Task<IReadOnlyList<StatusTotalResponse>> TotalPayoutsByStatusAsync(
            CancellationToken ct
        ) => throw new NotSupportedException();
    }
}
