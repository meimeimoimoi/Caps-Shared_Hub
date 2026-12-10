using Caps.Common.Domain;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain.Portal;
using Caps.Expert.Domain.Profiles;

namespace Caps.Expert.Application.Common;

/// <summary>Applies BR-M01 to every candidate Expert–Service and groups the bookable ones by expert.</summary>
public sealed class MarketplaceListing(
    IQualificationRepository qualifications,
    IServiceOfferingRepository offerings,
    IServiceCatalogRepository catalog,
    IExpertPolicyProvider policies,
    IExpertViolations violations,
    TimeProvider clock
) : IMarketplaceListing
{
    /// <summary>
    /// Public avatar of the expert's account, served by auth through the gateway. Unversioned: this service does
    /// not know when the avatar changed, so auth caches this URL only briefly.
    /// </summary>
    public static string AvatarPath(Guid userId) => $"/api/v1/users/{userId}/avatar";

    public async Task<IReadOnlyList<MarketplaceExpertResponse>> ListAsync(
        string? serviceCode,
        Guid? profileId,
        CancellationToken ct
    )
    {
        var candidates = await qualifications.ListMarketplaceCandidatesAsync(
            serviceCode,
            profileId,
            ct
        );
        if (candidates.Count == 0)
            return [];
        var profileIds = candidates.Select(x => x.ExpertProfileId).Distinct().ToArray();
        var prices = await offerings.ListAsync(profileIds, ct);
        var policy = await policies.GetPricingAsync(ct);
        var points = await violations.PointsAsync(
            profileIds,
            clock.GetUtcNow().AddDays(-ViolationRules.WindowDays),
            ct
        );
        var services = (await catalog.ListActiveAsync(ct)).ToDictionary(x => x.Code);

        return candidates
            .GroupBy(x => x.ExpertProfile)
            .Select(group =>
            {
                var profile = group.Key;
                var offers = group
                    .Select(q =>
                    {
                        var price = prices.FirstOrDefault(p =>
                            p.ExpertProfileId == profile.Id && p.ServiceCode == q.ServiceCode
                        );
                        var listed = MarketplaceRules.IsListed(
                            new(
                                q.Status,
                                profile.IsAccountActive,
                                services.ContainsKey(q.ServiceCode),
                                price != null && policy.Allows(price.Fee),
                                q.AcceptingRequests,
                                profile.Capacity > 0,
                                points.GetValueOrDefault(profile.Id) < ViolationRules.HideAt
                            )
                        );
                        return listed
                            ? new MarketplaceServiceResponse(
                                q.ServiceCode,
                                services[q.ServiceCode].Name,
                                price!.Fee,
                                price.TurnaroundHours,
                                q.DecidedAt
                            )
                            : null;
                    })
                    .OfType<MarketplaceServiceResponse>()
                    .ToArray();
                return offers.Length == 0
                    ? null
                    : new MarketplaceExpertResponse(
                        profile.Id.ToString(),
                        AvatarPath(profile.UserId),
                        ContactText.Hide(profile.DisplayName),
                        ContactText.Hide(profile.Title),
                        ContactText.Hide(profile.Company),
                        ContactText.Hide(profile.Location),
                        profile.YearsExperience,
                        profile.Fields,
                        ContactText.Hide(profile.Bio),
                        ContactText.Hide(profile.Highlights),
                        profile.RatingAvg,
                        profile.RatingCount,
                        offers,
                        profile.FreeSlots
                    );
            })
            .OfType<MarketplaceExpertResponse>()
            .OrderByDescending(x => x.FreeSlots > 0)
            .ThenByDescending(x => x.RatingAvg)
            .ToArray();
    }
}
