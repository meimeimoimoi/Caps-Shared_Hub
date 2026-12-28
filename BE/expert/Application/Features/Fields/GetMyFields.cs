using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Profiles;

namespace Caps.Expert.Application.Features.Fields;

/// <summary>The signed-in expert's fields and field requests.</summary>
public sealed record GetMyFieldsQuery(Guid UserId);

/// <summary>Tells the page which fields are locked and what each request is waiting for.</summary>
public sealed class GetMyFieldsHandler(
    IExpertProfileRepository profiles,
    IQualificationRepository qualifications,
    IFieldChangeRequests requests
) : IQueryHandler<GetMyFieldsQuery, MyFieldsResponse>
{
    public async Task<MyFieldsResponse> HandleAsync(GetMyFieldsQuery query, CancellationToken ct)
    {
        var profile =
            await profiles.FindByUserAsync(query.UserId, ct) ?? throw ExpertErrors.ExpertNotFound();
        var approved = await qualifications.ListApprovedAsync(profile.Id, ct);
        var history = await requests.ListByProfileAsync(profile.Id, ct);
        return new(
            profile.Fields,
            FieldChangeRules.RequiredFields(approved),
            FieldChangeRules.MaxFields,
            approved.Length > 0,
            history.Select(FieldChangeResponse.From).ToArray()
        );
    }
}
