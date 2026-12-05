using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain;

namespace Caps.Expert.Application.Features.ReviewCases;

/// <summary>The expert's name and contact email, whatever their status, for the operations inbox.</summary>
public sealed record GetExpertContactQuery(Guid ExpertProfileId);

/// <summary>Reads the profile; unlike the offer it does not require the expert to be bookable.</summary>
public sealed class GetExpertContactHandler(IExpertProfileRepository profiles)
    : IQueryHandler<GetExpertContactQuery, ExpertStaffContactResponse>
{
    public async Task<ExpertStaffContactResponse> HandleAsync(
        GetExpertContactQuery query,
        CancellationToken ct
    )
    {
        var profile =
            await profiles.FindAsync(query.ExpertProfileId, ct)
            ?? throw ExpertErrors.ExpertNotFound();
        return new(profile.DisplayName, profile.ContactEmail);
    }
}
