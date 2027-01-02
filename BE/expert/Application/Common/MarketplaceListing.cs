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
        var now = clock.GetUtcNow();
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
        var types = await offerings.ListTypesAsync(profileIds, ct);
        var since = now.AddDays(-ViolationRules.WindowDays);
        var points = await violations.PointsAsync(profileIds, since, ct);
        // New points lower the rank at once; they hide the expert only after the notice
        var hiding = await violations.PointsAsync(
            profileIds,
            since,
            ct,
            now.AddDays(-ViolationRules.NoticeDays)
        );
        var services = (await catalog.ListActiveAsync(ct)).ToDictionary(x => x.Code);
        var experts = candidates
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
                        var own = types
                            .Where(t =>
                                t.ExpertProfileId == profile.Id && t.ServiceCode == q.ServiceCode
                            )
                            .ToArray();
                        // Prices are per document type: bookable once one type is taken at an allowed price
                        var open = own.Where(t => t.IsOpen(policy))
                            .Select(t => t.Fee!.Value)
                            .ToArray();
                        var listed = MarketplaceRules.IsListed(
                            new(
                                q.Status,
                                profile.IsAccountActive,
                                services.ContainsKey(q.ServiceCode),
                                price != null && open.Length > 0,
                                q.AcceptingRequests,
                                profile.Capacity > 0,
                                hiding.GetValueOrDefault(profile.Id) < ViolationRules.HideAt
                            )
                        );
                        return listed
                            ? new MarketplaceServiceResponse(
                                q.ServiceCode,
                                services[q.ServiceCode].Name,
                                open.Min(),
                                price!.TurnaroundHours,
                                q.DecidedAt,
                                [
                                    .. own.Select(t => new DocumentTypeOfferResponse(
                                        t.DocumentType,
                                        t.Fee,
                                        t.IsOpen(policy)
                                    )),
                                ]
                            )
                            : null;
                    })
                    .OfType<MarketplaceServiceResponse>()
                    .ToArray();
                if (offers.Length == 0)
                {
                    return null;
                }
                var facts = new RankFacts(
                    profile.Id,
                    profile.FreeSlots > 0,
                    points.GetValueOrDefault(profile.Id),
                    profile.RatingAvg,
                    profile.RatingCount,
                    offers.Min(o => o.ApprovedAt)
                );
                return new Listed(
                    new MarketplaceExpertResponse(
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
                        // The public listing says only open or full (docs, Trí 01/01/2027), never how many
                        Math.Min(profile.FreeSlots, 1),
                        MarketplaceRanking.IsNew(facts, now)
                    ),
                    facts
                );
            })
            .OfType<Listed>()
            .ToArray();

        // Ranked per service: the page lists one service at a time, so the reserved slots  must hold within it
        var ranks = experts
            .SelectMany(x => x.Expert.Services, (x, s) => (Listed: x, s.ServiceCode))
            .GroupBy(p => p.ServiceCode, p => p.Listed)
            .SelectMany(g =>
                MarketplaceRanking
                    .Order(g.ToArray(), x => x.Facts, now)
                    .Select((x, i) => (Key: (x.Expert.ExpertId, g.Key), Rank: i + 1))
            )
            .ToDictionary(p => p.Key, p => p.Rank);

        var ranked = MarketplaceRanking.Order(experts, x => x.Facts, now);
        return
        [
            .. ranked.Select(x =>
                x.Expert with
                {
                    Services =
                    [
                        .. x.Expert.Services.Select(s =>
                            s with
                            {
                                Rank = ranks[(x.Expert.ExpertId, s.ServiceCode)],
                            }
                        ),
                    ],
                }
            ),
        ];
    }

    private sealed record Listed(MarketplaceExpertResponse Expert, RankFacts Facts);
}
