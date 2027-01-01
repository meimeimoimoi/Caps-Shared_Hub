using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.Common;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Applications;

namespace Caps.Expert.Application.Features.ReviewCases;

/// <summary>The offer the workflow service books when a client requests a review.</summary>
/// <param name="RequesterUserId">The client of a new booking; null when an existing case is paid.</param>
public sealed record GetReviewOfferQuery(
    Guid ExpertProfileId,
    string ServiceCode,
    Guid? RequesterUserId = null
);

/// <summary>
/// Bookable means listed on the Marketplace (the same BR-M01 check), so a client can never book what the
/// Marketplace would hide. The fee and late rule are the ones in force now; the case freezes them.
/// </summary>
public sealed class GetReviewOfferHandler(
    IMarketplaceListing listing,
    IExpertProfileRepository profiles,
    IExpertApplicationRepository applications,
    IQualificationRepository qualifications,
    IServiceOfferingRepository offerings,
    IPlatformFeeRepository fees,
    TimeProvider clock
) : IQueryHandler<GetReviewOfferQuery, ReviewOfferResponse>
{
    public async Task<ReviewOfferResponse> HandleAsync(
        GetReviewOfferQuery query,
        CancellationToken ct
    )
    {
        if (query.RequesterUserId is { } requester && await KeptFromBookingAsync(requester, ct))
        {
            throw ExpertErrors.ExpertAccountCannotBook();
        }
        var code = query.ServiceCode.Trim().ToUpperInvariant();
        var listed = await listing.ListAsync(code, query.ExpertProfileId, ct);
        if (!listed.Any(e => e.Services.Any(s => s.ServiceCode == code)))
        {
            throw ExpertErrors.ExpertNotBookable();
        }

        var profile = await profiles.FindAsync(query.ExpertProfileId, ct);
        var offering = await offerings.FindAsync(query.ExpertProfileId, code, ct);
        var fee = await fees.FindCurrentAsync(code, clock.GetUtcNow(), ct);
        if (profile == null || offering == null || fee == null)
        {
            throw ExpertErrors.ExpertNotBookable();
        }
        return new(
            profile.UserId,
            offering.Id,
            offering.Fee,
            offering.TurnaroundHours,
            fee.Percent,
            fee.LatePenaltyHours,
            fee.LatePenaltyPercent,
            fee.LateCancelHours,
            fee.NoResponseDays,
            fee.NoResponseRefundPercent,
            fee.NoResponseExpertPercent,
            profile.FreeSlots,
            fee.NoDeliveryRefundPercent,
            profile.ContactEmail,
            profile.Fields,
            listed.SelectMany(e => e.Services).First(s => s.ServiceCode == code).Types
        );
    }

    private async Task<bool> KeptFromBookingAsync(Guid userId, CancellationToken ct)
    {
        var own = await profiles.FindByUserAsync(userId, ct);
        if (own == null)
            return false;
        var latest = await applications.FindLatestAsync(own.Id, ct);
        if (latest != null && ExpertApplicationStatus.KeepsFromBooking(latest.Status))
            return true;
        var services = await qualifications.ListLatestByProfileAsync(own.Id, ct);
        return services.Any(x => x.KeepsFromBooking);
    }
}
