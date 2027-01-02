namespace Caps.Expert.Application.DTOs.Responses;

/// <summary>
/// A listed expert (BR-M01): public profile, the services they can be booked for with the approved price,
/// and whether they take cases now. Evidence and CV are never public.
/// </summary>
/// <param name="AvatarUrl">
/// Gateway path of the account avatar (auth); 404 when the expert has none, then show initials.
/// </param>
/// <param name="FreeSlots">1 when the expert takes cases now, 0 when full (still listed, not bookable); the real count is never public.</param>
/// <param name="IsNew">Approved within 90 days and fewer than 5 ratings: shown with the "new" badge.</param>
public sealed record MarketplaceExpertResponse(
    string ExpertId,
    string AvatarUrl,
    string? DisplayName,
    string? Title,
    string? Company,
    string? Location,
    int? YearsExperience,
    string[] Fields,
    string? Bio,
    string? Highlights,
    decimal RatingAvg,
    int RatingCount,
    MarketplaceServiceResponse[] Services,
    int FreeSlots,
    bool IsNew
);

/// <summary>One bookable service of a listed expert.</summary>
/// <param name="Price">The expert's own price for the service; snapshotted on the case.</param>
/// <param name="SlaHours">Delivery time in hours from accepting the case, set by the expert.</param>
/// <param name="ApprovedAt">When the service was approved (final approval).</param>
public sealed record MarketplaceServiceResponse(
    string ServiceCode,
    string ServiceName,
    // The lowest price over the document types the expert takes
    long Price,
    int SlaHours,
    DateTimeOffset? ApprovedAt,
    DocumentTypeOfferResponse[]? Types = null
)
{
    /// <summary>1-based place in the recommended order of this service's listing.</summary>
    public int Rank { get; init; }
}
