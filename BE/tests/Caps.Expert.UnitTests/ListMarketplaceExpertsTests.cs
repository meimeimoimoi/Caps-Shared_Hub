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

    [Theory]
    [InlineData(" human_verification", "HUMAN_VERIFICATION")]
    [InlineData("  ", null)]
    [InlineData(null, null)]
    public async Task The_service_code_is_normalised_and_the_published_order_kept(
        string? service,
        string? expected
    )
    {
        var listing = new FixedListing([Senior, Mid, Unknown]);

        var experts = await new ListMarketplaceExpertsHandler(listing).HandleAsync(
            new(service),
            CancellationToken.None
        );

        Assert.Equal(expected, listing.AskedFor);
        Assert.Equal(["senior", "mid", "unknown"], experts.Select(e => e.ExpertId));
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

    // Returns the same list for any service and remembers the code it was asked for
    private sealed class FixedListing(IReadOnlyList<MarketplaceExpertResponse> experts)
        : IMarketplaceListing
    {
        public string? AskedFor { get; private set; }

        public Task<IReadOnlyList<MarketplaceExpertResponse>> ListAsync(
            string? serviceCode,
            Guid? profileId,
            CancellationToken ct
        )
        {
            AskedFor = serviceCode;
            return Task.FromResult(experts);
        }
    }
}
