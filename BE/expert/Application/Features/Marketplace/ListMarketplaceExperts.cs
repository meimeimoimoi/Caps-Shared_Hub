using Caps.Common.Application;
using Caps.Expert.Application.Common;
using Caps.Expert.Application.DTOs.Responses;

namespace Caps.Expert.Application.Features.Marketplace;

/// <summary>Public Marketplace search; null service means every service.</summary>
public sealed record ListMarketplaceExpertsQuery(
    string? ServiceCode,
    long? MaxFee = null,
    int? MinYears = null
);

/// <summary>Only experts meeting BR-M01 for at least one service are returned.</summary>
public sealed class ListMarketplaceExpertsHandler(IMarketplaceListing listing)
    : IQueryHandler<ListMarketplaceExpertsQuery, IReadOnlyList<MarketplaceExpertResponse>>
{
    public async Task<IReadOnlyList<MarketplaceExpertResponse>> HandleAsync(
        ListMarketplaceExpertsQuery query,
        CancellationToken ct
    )
    {
        var code = string.IsNullOrWhiteSpace(query.ServiceCode)
            ? null
            : query.ServiceCode.Trim().ToUpperInvariant();
        var experts = await listing.ListAsync(code, null, ct);
        // Filters only drop experts, so the recommended order and ranks stay as published
        return
        [
            .. experts.Where(e =>
                (query.MinYears is not { } years || e.YearsExperience >= years)
                && (
                    query.MaxFee is not { } fee
                    || e.Services.Any(s =>
                        (code == null || s.ServiceCode == code) && s.Price <= fee
                    )
                )
            ),
        ];
    }
}
