using Caps.Expert.Application.Common;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Application.Features.Marketplace;

namespace Caps.Expert.UnitTests;

public sealed class ListMarketplaceExpertsTests
{
    private static readonly MarketplaceExpertResponse Senior = Expert(
        "senior",
        12,
        ("HUMAN_VERIFICATION", 2_000_000),
        ("DRAFT_REVIEW", 500_000)
    );
    private static readonly MarketplaceExpertResponse Mid = Expert(
        "mid",
        5,
        ("HUMAN_VERIFICATION", 550_000)
    );
    private static readonly MarketplaceExpertResponse Unknown = Expert(
        "unknown",
        null,
        ("HUMAN_VERIFICATION", 1_000_000)
    );

    [Fact]
    public async Task No_filter_keeps_every_expert_in_the_published_order()
    {
        var ids = await Ids(new("HUMAN_VERIFICATION"));

        Assert.Equal(["senior", "mid", "unknown"], ids);
    }

    [Fact]
    public async Task Min_years_drops_fewer_years_and_experts_without_years()
    {
        var ids = await Ids(new("HUMAN_VERIFICATION", MinYears: 10));

        Assert.Equal(["senior"], ids);
    }

    [Fact]
    public async Task Max_fee_checks_the_price_of_the_service_being_listed()
    {
        // Senior is cheap for DRAFT_REVIEW but costs 2,000,000 for HUMAN_VERIFICATION; the code is normalised first
        var ids = await Ids(new(" human_verification", MaxFee: 1_000_000));

        Assert.Equal(["mid", "unknown"], ids);
    }

    [Fact]
    public async Task Without_a_service_any_service_under_the_max_fee_counts()
    {
        var ids = await Ids(new(null, MaxFee: 600_000));

        Assert.Equal(["senior", "mid"], ids);
    }

    [Fact]
    public async Task Both_filters_must_hold()
    {
        var ids = await Ids(new("HUMAN_VERIFICATION", MaxFee: 1_000_000, MinYears: 5));

        Assert.Equal(["mid"], ids);
    }

    private static async Task<string[]> Ids(ListMarketplaceExpertsQuery query)
    {
        var handler = new ListMarketplaceExpertsHandler(new FixedListing([Senior, Mid, Unknown]));
        var experts = await handler.HandleAsync(query, CancellationToken.None);
        return [.. experts.Select(e => e.ExpertId)];
    }

    private static MarketplaceExpertResponse Expert(
        string id,
        int? years,
        params (string Code, long Price)[] services
    ) =>
        new(
            id,
            "",
            id,
            null,
            null,
            null,
            years,
            [],
            null,
            null,
            0m,
            0,
            [
                .. services.Select(s => new MarketplaceServiceResponse(
                    s.Code,
                    s.Code,
                    s.Price,
                    24,
                    null
                )),
            ],
            1,
            false
        );

    // Returns the same list for any service, so only the handler's own filtering is tested
    private sealed class FixedListing(IReadOnlyList<MarketplaceExpertResponse> experts)
        : IMarketplaceListing
    {
        public Task<IReadOnlyList<MarketplaceExpertResponse>> ListAsync(
            string? serviceCode,
            Guid? profileId,
            CancellationToken ct
        ) => Task.FromResult(experts);
    }
}
