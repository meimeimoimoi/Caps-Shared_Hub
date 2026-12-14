using Caps.Expert.Domain.Portal;

namespace Caps.Expert.UnitTests;

// Recommended marketplace order (07 section 10A.1)
public class MarketplaceRankingTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 10, 1, 0, 0, TimeSpan.Zero);

    [Fact]
    public void One_lucky_five_star_does_not_beat_forty_ratings_of_four_point_nine()
    {
        var many = Facts(4.9m, 40);
        var lucky = Facts(5m, 1);

        var order = MarketplaceRanking.Order([lucky, many], f => f, Now);

        Assert.Equal(new[] { many, lucky }, order);
    }

    [Fact]
    public void New_experts_take_positions_three_six_and_nine()
    {
        var regular = Enumerable.Range(0, 7).Select(_ => Facts(4.5m, 10));
        var fresh = Enumerable.Range(0, 3).Select(_ => Facts(0m, 0, Now.AddDays(-10)));

        var order = MarketplaceRanking.Order([.. fresh, .. regular], f => f, Now);

        var newPositions = order
            .Select((f, i) => (f, i))
            .Where(x => x.f.RatingCount == 0)
            .Select(x => x.i);
        Assert.Equal(new[] { 2, 5, 8 }, newPositions);
    }

    [Fact]
    public void An_expert_is_no_longer_new_after_ninety_days()
    {
        Assert.True(MarketplaceRanking.IsNew(Facts(0m, 0, Now.AddDays(-89)), Now));
        Assert.False(MarketplaceRanking.IsNew(Facts(0m, 0, Now.AddDays(-91)), Now));
    }

    [Fact]
    public void The_same_day_gives_the_same_order()
    {
        var experts = Enumerable.Range(0, 20).Select(_ => Facts(4.5m, 10)).ToArray();

        var morning = MarketplaceRanking.Order(experts, f => f, Now);
        var later = MarketplaceRanking.Order(experts, f => f, Now.AddHours(5));

        Assert.Equal(morning, later);
    }

    [Fact]
    public void Every_new_expert_reaches_page_one_within_34_days_when_100_are_approved_at_once()
    {
        var old = Enumerable.Range(0, 20).Select(_ => Facts(4.6m, 12));
        var batch = Enumerable.Range(0, 100).Select(_ => Facts(0m, 0, Now.AddDays(-1))).ToArray();
        RankFacts[] experts = [.. old, .. batch];

        var seen = Enumerable
            .Range(0, 34)
            .SelectMany(d => MarketplaceRanking.Order(experts, f => f, Now.AddDays(d)).Take(10))
            .Where(f => f.RatingCount == 0)
            .Select(f => f.ExpertId)
            .ToHashSet();

        Assert.Equal(100, seen.Count);
    }

    [Fact]
    public void A_few_new_experts_get_one_reserved_slot_not_three()
    {
        var old = Enumerable.Range(0, 47).Select(_ => Facts(4.5m, 10));
        var fresh = Enumerable.Range(0, 3).Select(_ => Facts(0m, 0, Now.AddDays(-10)));

        var order = MarketplaceRanking.Order([.. fresh, .. old], f => f, Now);

        var newOnPageOne = order.Take(10).Select((f, i) => (f, i)).Where(x => x.f.RatingCount == 0);
        Assert.Equal(new[] { 2 }, newOnPageOne.Select(x => x.i));
    }

    [Fact]
    public void With_one_reserved_slot_every_new_expert_still_gets_a_turn()
    {
        var old = Enumerable.Range(0, 54).Select(_ => Facts(4.5m, 10));
        var fresh = Enumerable.Range(0, 6).Select(_ => Facts(0m, 0, Now.AddDays(-1))).ToArray();
        RankFacts[] experts = [.. old, .. fresh];

        var seen = Enumerable
            .Range(0, 6)
            .Select(d => MarketplaceRanking.Order(experts, f => f, Now.AddDays(d))[2])
            .Select(f => f.ExpertId)
            .ToHashSet();

        Assert.Equal(fresh.Select(f => f.ExpertId).ToHashSet(), seen);
    }

    private static RankFacts Facts(decimal rating, int count, DateTimeOffset? listedSince = null) =>
        new(Guid.NewGuid(), true, 0, rating, count, listedSince ?? Now.AddDays(-365));
}
