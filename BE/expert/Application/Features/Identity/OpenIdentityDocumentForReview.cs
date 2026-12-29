using Caps.Common.Application;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Application.DTOs.Responses;
using Caps.Expert.Domain;

namespace Caps.Expert.Application.Features.Identity;

/// <summary>Opens one submitted identity image of the application the reviewer holds.</summary>
public sealed record OpenIdentityDocumentForReviewQuery(
    Guid ApplicationId,
    Guid DocumentId,
    Guid ReviewerUserId
);

/// <summary>
/// The claim is checked on every open: releasing, expiry, reassignment or a decision ends access for the former
/// holder. Erased or unsent images are EVIDENCE_NOT_FOUND.
/// </summary>
public sealed class OpenIdentityDocumentForReviewHandler(
    IExpertApplicationRepository applications,
    IIdentityDocumentRepository identity,
    IIdentityDocumentStorage storage,
    IExpertPolicyProvider policies,
    TimeProvider clock
) : IQueryHandler<OpenIdentityDocumentForReviewQuery, ExpertEvidenceFile>
{
    public async Task<ExpertEvidenceFile> HandleAsync(
        OpenIdentityDocumentForReviewQuery query,
        CancellationToken ct
    )
    {
        var application =
            await applications.FindWithProfileAsync(query.ApplicationId, ct)
            ?? throw ExpertErrors.ApplicationNotFound();
        var hold = (await policies.GetReviewClaimAsync(ct)).Hold;
        application.EnsureClaimedBy(query.ReviewerUserId, clock.GetUtcNow(), hold);
        var document = await identity.FindAsync(query.DocumentId, query.ApplicationId, ct);
        if (document is not { IsErased: false, SubmittedAt: not null })
            throw ExpertErrors.EvidenceNotFound();
        var content = await storage.OpenAsync(document.StorageKey, ct);
        return new(content, document.ContentType, "") { ReviewClaimedAt = application.ClaimedAt };
    }
}
