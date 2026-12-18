using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain.Profiles;
using Caps.Expert.Domain.Reviews;

namespace Caps.Expert.Application.Features.Fields;

/// <summary>Every field request waiting for a reviewer.</summary>
public sealed record ListPendingFieldChangesQuery;

/// <summary>Oldest first, so reviewers answer in order. Suspended experts' requests wait outside the queue.</summary>
public sealed class ListPendingFieldChangesHandler(
    IFieldChangeRequests requests,
    IQualificationRepository qualifications,
    IExpertPolicyProvider policies
) : IQueryHandler<ListPendingFieldChangesQuery, IReadOnlyList<PendingFieldChangeResponse>>
{
    public async Task<IReadOnlyList<PendingFieldChangeResponse>> HandleAsync(
        ListPendingFieldChangesQuery query,
        CancellationToken ct
    )
    {
        var maxRounds = (await policies.GetReviewWorkAsync(ct)).MaxInformationRequests;
        var rows = new List<PendingFieldChangeResponse>();
        // ponytail: two queries per request and no paging; batch it if the queue grows long
        foreach (var request in await requests.ListPendingAsync(ct))
        {
            var expert = request.ExpertProfile;
            if (!await qualifications.IsActiveExpertAsync(expert, ct))
                continue;
            var rejection = FieldChangeRequest.LatestRejection(
                await requests.ListByProfileAsync(expert.Id, ct),
                request.Field
            );
            rows.Add(
                new(
                    FieldChangeResponse.From(request),
                    expert.DisplayName,
                    expert.ContactEmail,
                    expert.YearsExperience,
                    expert.Fields,
                    InformationRequestRules.CanRequest(request.InformationRounds, maxRounds),
                    rejection == null ? null : FieldChangeResponse.From(rejection)
                )
            );
        }
        return rows;
    }
}
