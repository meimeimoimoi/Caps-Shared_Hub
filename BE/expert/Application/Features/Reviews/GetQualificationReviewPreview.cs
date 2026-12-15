using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Qualifications;

namespace Caps.Expert.Application.Features.Reviews;

/// <summary>Requests the limited Gate 2 preview for a reviewer.</summary>
public sealed record GetQualificationReviewPreviewQuery(Guid QualificationId, Guid ReviewerUserId);

/// <summary>Returns Gate 2 claim state and permitted preview metadata.</summary>
public sealed class GetQualificationReviewPreviewHandler(
    IQualificationRepository qualifications,
    ICompetencyEvidenceRepository evidence,
    IServiceCatalogRepository catalog,
    IExpertPolicyProvider policies,
    TimeProvider clock
) : IQueryHandler<GetQualificationReviewPreviewQuery, ReviewPreviewResponse>
{
    public async Task<ReviewPreviewResponse> HandleAsync(
        GetQualificationReviewPreviewQuery query,
        CancellationToken ct
    )
    {
        var qualification =
            await qualifications.FindWithProfileAsync(query.QualificationId, ct)
            ?? throw ExpertErrors.QualificationNotFound();
        var hold = (await policies.GetReviewClaimAsync(ct)).Hold;
        var holder = qualification.ClaimHolder(clock.GetUtcNow(), hold);
        var mine =
            holder == query.ReviewerUserId
            && qualification.ExpertProfile.UserId != query.ReviewerUserId;
        var canClaim =
            holder is null
            && qualification.IsClaimable
            && qualification.ExpertProfile.UserId != query.ReviewerUserId;

        ReviewPreviewGroup[]? groups = null;
        if (canClaim)
        {
            var links = await evidence.ListLinksAsync(qualification.Id, ct);
            var descriptions = await evidence.ListDescriptionsAsync(qualification.Id, ct);
            groups = CompetencyCriteria
                .Codes.Select(code => new ReviewPreviewGroup(
                    code,
                    links
                        .Where(link => link.Competency == code)
                        .Select(link => link.EvidenceId)
                        .Distinct()
                        .Count(),
                    descriptions.Any(description => description.Competency == code)
                ))
                .ToArray();
        }

        var service = await catalog.FindAsync(qualification.ServiceCode, ct);
        return new(
            qualification.Id,
            qualification.Status,
            qualification.SubmittedAt,
            mine,
            holder is not null && !mine,
            canClaim,
            mine ? qualification.ClaimExpiresAt(hold) : null,
            service?.Name ?? qualification.ServiceCode,
            groups,
            canClaim
                ? ReviewPreviewExperience.Band(qualification.ExpertProfile.YearsExperience)
                : null
        )
        {
            AuditServiceCode = qualification.ServiceCode,
        };
    }
}
