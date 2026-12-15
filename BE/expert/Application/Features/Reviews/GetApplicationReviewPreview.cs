using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Applications;

namespace Caps.Expert.Application.Features.Reviews;

/// <summary>Requests the limited Gate 1 preview for a reviewer.</summary>
public sealed record GetApplicationReviewPreviewQuery(Guid ApplicationId, Guid ReviewerUserId);

/// <summary>Returns Gate 1 claim state and permitted preview metadata.</summary>
public sealed class GetApplicationReviewPreviewHandler(
    IExpertApplicationRepository applications,
    IExpertEvidenceRepository evidence,
    IExpertPolicyProvider policies,
    TimeProvider clock
) : IQueryHandler<GetApplicationReviewPreviewQuery, ReviewPreviewResponse>
{
    public async Task<ReviewPreviewResponse> HandleAsync(
        GetApplicationReviewPreviewQuery query,
        CancellationToken ct
    )
    {
        var application =
            await applications.FindWithProfileAsync(query.ApplicationId, ct)
            ?? throw ExpertErrors.ApplicationNotFound();
        var hold = (await policies.GetReviewClaimAsync(ct)).Hold;
        var holder = application.ClaimHolder(clock.GetUtcNow(), hold);
        var mine =
            holder == query.ReviewerUserId
            && application.ExpertProfile.UserId != query.ReviewerUserId;
        var canClaim =
            holder is null
            && application.IsClaimable
            && application.ExpertProfile.UserId != query.ReviewerUserId;

        ReviewPreviewGroup[]? groups = null;
        if (canClaim)
        {
            var files = await evidence.ListAsync(application.Id, ct);
            groups = ApplicationRules
                .EvidenceCodes.Select(code => new ReviewPreviewGroup(
                    code,
                    files.Count(file => file.EvidenceType == code)
                ))
                .ToArray();
        }

        return new(
            application.Id,
            application.Status,
            application.SubmittedAt,
            mine,
            holder is not null && !mine,
            canClaim,
            mine ? application.ClaimExpiresAt(hold) : null,
            Groups: groups,
            ExperienceBand: canClaim
                ? ReviewPreviewExperience.Band(application.ExpertProfile.YearsExperience)
                : null
        );
    }
}
