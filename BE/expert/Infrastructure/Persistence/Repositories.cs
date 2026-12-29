using Caps.Expert.Application.Abstractions;
using Caps.Expert.Domain.Applications;
using Caps.Expert.Domain.Catalog;
using Caps.Expert.Domain.Policies;
using Caps.Expert.Domain.Pricing;
using Caps.Expert.Domain.Profiles;
using Caps.Expert.Domain.Qualifications;
using Caps.Expert.Domain.Reviews;
using Microsoft.EntityFrameworkCore;

namespace Caps.Expert.Infrastructure.Persistence;

/// <summary>EF Core store for expert profiles.</summary>
public sealed class ExpertProfileRepository(ExpertDbContext db) : IExpertProfileRepository
{
    public Task<ExpertProfile?> FindByUserAsync(Guid userId, CancellationToken ct) =>
        db.ExpertProfiles.SingleOrDefaultAsync(x => x.UserId == userId, ct);

    public Task<ExpertProfile?> FindAsync(Guid profileId, CancellationToken ct) =>
        db.ExpertProfiles.AsNoTracking().SingleOrDefaultAsync(x => x.Id == profileId, ct);

    public void Add(ExpertProfile profile) => db.ExpertProfiles.Add(profile);
}

/// <summary>EF Core store for applications and their history.</summary>
public sealed class ExpertApplicationRepository(ExpertDbContext db) : IExpertApplicationRepository
{
    public Task<ExpertApplication?> FindLatestAsync(Guid profileId, CancellationToken ct) =>
        db
            .ExpertApplications.Where(x => x.ExpertProfileId == profileId)
            .OrderByDescending(x => x.CreatedAt)
            .FirstOrDefaultAsync(ct);

    public Task<ExpertApplication?> FindWithProfileAsync(
        Guid applicationId,
        CancellationToken ct
    ) =>
        db
            .ExpertApplications.Include(x => x.ExpertProfile)
            .SingleOrDefaultAsync(x => x.Id == applicationId, ct);

    public Task<Guid?> FindApplicantUserIdAsync(Guid applicationId, CancellationToken ct) =>
        db
            .ExpertApplications.Where(x => x.Id == applicationId)
            .Select(x => (Guid?)x.ExpertProfile.UserId)
            .SingleOrDefaultAsync(ct);

    public async Task<IReadOnlyList<ExpertApplication>> ListByStatusAsync(
        string status,
        CancellationToken ct
    ) =>
        await db
            .ExpertApplications.AsNoTracking()
            .Include(x => x.ExpertProfile)
            .Where(x => x.Status == status)
            .OrderBy(x => x.SubmittedAt)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<ExpertApplicationEvent>> ListEventsAsync(
        Guid applicationId,
        CancellationToken ct
    ) =>
        await db
            .ExpertApplicationEvents.AsNoTracking()
            .Where(x => x.ApplicationId == applicationId)
            .OrderBy(x => x.CreatedAt)
            .ToListAsync(ct);

    public async Task<bool> TryClaimAsync(
        ExpertApplication application,
        Guid reviewerUserId,
        DateTimeOffset now,
        DateTimeOffset expiredBefore,
        CancellationToken ct
    )
    {
        // One conditional UPDATE, never read-then-write: the row is only taken while it is still free
        var updated = await db
            .ExpertApplications.Where(x =>
                x.Id == application.Id
                && x.Status == ExpertApplicationStatus.Submitted
                && (
                    x.ClaimedByUserId == null
                    || x.ClaimedByUserId == reviewerUserId
                    || x.ClaimedAt <= expiredBefore
                )
            )
            .ExecuteUpdateAsync(
                s =>
                    s.SetProperty(x => x.ClaimedByUserId, reviewerUserId)
                        .SetProperty(x => x.ClaimedAt, now)
                        .SetProperty(x => x.UpdatedAt, now),
                ct
            );
        if (updated == 0)
            return false;
        await db.Entry(application).ReloadAsync(ct);
        return true;
    }

    public void Add(ExpertApplication application) => db.ExpertApplications.Add(application);

    public void AddEvent(ExpertApplicationEvent applicationEvent) =>
        db.ExpertApplicationEvents.Add(applicationEvent);
}

/// <summary>EF Core store for evidence metadata.</summary>
public sealed class IdentityDocumentRepository(ExpertDbContext db) : IIdentityDocumentRepository
{
    public async Task<IReadOnlyList<IdentityDocument>> ListAsync(
        Guid applicationId,
        CancellationToken ct
    ) =>
        await db
            .IdentityDocuments.AsNoTracking()
            .Where(x => x.ApplicationId == applicationId)
            .OrderBy(x => x.UploadedAt)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<IdentityDocument>> ListTrackedAsync(
        Guid applicationId,
        CancellationToken ct
    ) =>
        await db
            .IdentityDocuments.Where(x => x.ApplicationId == applicationId)
            .OrderBy(x => x.UploadedAt)
            .ToListAsync(ct);

    public Task<IdentityDocument?> FindAsync(
        Guid documentId,
        Guid applicationId,
        CancellationToken ct
    ) =>
        db
            .IdentityDocuments.AsNoTracking()
            .SingleOrDefaultAsync(x => x.Id == documentId && x.ApplicationId == applicationId, ct);

    public Task<bool> IsHeldAsync(Guid documentId, CancellationToken ct) =>
        db.IdentityDocumentHolds.AnyAsync(
            h => h.DocumentId == documentId && h.ReleasedAt == null,
            ct
        );

    public void Add(IdentityDocument document) => db.IdentityDocuments.Add(document);
}

public sealed class ExpertEvidenceRepository(ExpertDbContext db) : IExpertEvidenceRepository
{
    public async Task<IReadOnlyList<ExpertEvidence>> ListAsync(
        Guid applicationId,
        CancellationToken ct
    ) =>
        await db
            .ExpertEvidences.AsNoTracking()
            .Where(x => x.ApplicationId == applicationId && x.QualificationId == null)
            .OrderBy(x => x.CreatedAt)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<ExpertEvidence>> ListTrackedAsync(
        Guid applicationId,
        CancellationToken ct
    ) =>
        await db
            .ExpertEvidences.Where(x =>
                x.ApplicationId == applicationId && x.QualificationId == null
            )
            .OrderBy(x => x.CreatedAt)
            .ToListAsync(ct);

    public Task<int> CountAsync(Guid applicationId, CancellationToken ct) =>
        db.ExpertEvidences.CountAsync(
            x => x.ApplicationId == applicationId && x.QualificationId == null,
            ct
        );

    public Task<bool> HasCodeAsync(Guid applicationId, string code, CancellationToken ct) =>
        db.ExpertEvidences.AnyAsync(
            x =>
                x.ApplicationId == applicationId
                && x.QualificationId == null
                && x.EvidenceType == code,
            ct
        );

    public Task<bool> AnyAddedAfterAsync(
        Guid applicationId,
        DateTimeOffset? since,
        CancellationToken ct
    ) =>
        db.ExpertEvidences.AnyAsync(
            x =>
                x.ApplicationId == applicationId
                && x.QualificationId == null
                && x.CreatedAt > since,
            ct
        );

    public Task<ExpertEvidence?> FindAsync(
        Guid evidenceId,
        Guid applicationId,
        CancellationToken ct
    ) =>
        db.ExpertEvidences.SingleOrDefaultAsync(
            x =>
                x.Id == evidenceId && x.ApplicationId == applicationId && x.QualificationId == null,
            ct
        );

    public Task<ExpertEvidence?> FindOwnedAsync(
        Guid evidenceId,
        Guid userId,
        CancellationToken ct
    ) =>
        db
            .ExpertEvidences.AsNoTracking()
            .Where(x =>
                x.Id == evidenceId
                && db.ExpertProfiles.Any(p => p.Id == x.ExpertProfileId && p.UserId == userId)
            )
            .SingleOrDefaultAsync(ct);

    public void Add(ExpertEvidence evidence) => db.ExpertEvidences.Add(evidence);

    public void Remove(ExpertEvidence evidence) => db.ExpertEvidences.Remove(evidence);
}

/// <summary>EF Core store for Gate 1 per-requirement results.</summary>
public sealed class EligibilityCheckRepository(ExpertDbContext db) : IEligibilityCheckRepository
{
    public async Task<IReadOnlyList<EligibilityCheck>> ListLatestAsync(
        Guid applicationId,
        CancellationToken ct
    )
    {
        var rows = db.EligibilityChecks.AsNoTracking().Where(x => x.ApplicationId == applicationId);
        var latest = await rows.MaxAsync(x => (DateTimeOffset?)x.CreatedAt, ct);
        if (latest == null)
            return [];
        var checks = await rows.Where(x => x.CreatedAt == latest).ToListAsync(ct);
        return checks.OrderBy(x => Array.IndexOf(EligibilityCriteria.Codes, x.Criterion)).ToList();
    }

    public void AddRange(IEnumerable<EligibilityCheck> checks) =>
        db.EligibilityChecks.AddRange(checks);
}

/// <summary>EF Core store for the service catalog.</summary>
public sealed class ServiceCatalogRepository(ExpertDbContext db) : IServiceCatalogRepository
{
    public async Task<IReadOnlyList<ServiceCatalogItem>> ListActiveAsync(CancellationToken ct) =>
        await db
            .ServiceCatalog.AsNoTracking()
            .Where(x => x.Status == ServiceCatalogItem.Active)
            .OrderBy(x => x.SortOrder)
            .ToListAsync(ct);

    public Task<ServiceCatalogItem?> FindAsync(string code, CancellationToken ct) =>
        db.ServiceCatalog.AsNoTracking().SingleOrDefaultAsync(x => x.Code == code, ct);
}

/// <summary>EF Core store for Expert-Service qualifications and their history.</summary>
public sealed class QualificationRepository(ExpertDbContext db, DemoSigningSettings? signing = null)
    : IQualificationRepository
{
    public Task<ExpertServiceQualification?> FindLatestAsync(
        Guid profileId,
        string serviceCode,
        CancellationToken ct
    ) =>
        db
            .Qualifications.Where(x =>
                x.ExpertProfileId == profileId && x.ServiceCode == serviceCode
            )
            .OrderByDescending(x => x.CreatedAt)
            .FirstOrDefaultAsync(ct);

    public async Task<IReadOnlyList<ExpertServiceQualification>> ListLatestByProfileAsync(
        Guid profileId,
        CancellationToken ct
    )
    {
        var all = await db
            .Qualifications.AsNoTracking()
            .Where(x => x.ExpertProfileId == profileId)
            .ToListAsync(ct);
        return all.GroupBy(x => x.ServiceCode)
            .Select(g => g.OrderByDescending(x => x.CreatedAt).First())
            .ToList();
    }

    public Task<ExpertServiceQualification?> FindOwnedAsync(
        Guid qualificationId,
        Guid userId,
        CancellationToken ct
    ) =>
        db
            .Qualifications.Include(x => x.ExpertProfile)
            .SingleOrDefaultAsync(
                x => x.Id == qualificationId && x.ExpertProfile.UserId == userId,
                ct
            );

    public Task<ExpertServiceQualification?> FindWithProfileAsync(
        Guid qualificationId,
        CancellationToken ct
    ) =>
        db
            .Qualifications.Include(x => x.ExpertProfile)
            .SingleOrDefaultAsync(x => x.Id == qualificationId, ct);

    public Task<Guid?> FindApplicantUserIdAsync(Guid qualificationId, CancellationToken ct) =>
        db
            .Qualifications.Where(x => x.Id == qualificationId)
            .Select(x => (Guid?)x.ExpertProfile.UserId)
            .SingleOrDefaultAsync(ct);

    public async Task<IReadOnlyList<ExpertServiceQualification>> ListByStatusAsync(
        string status,
        CancellationToken ct
    ) =>
        await db
            .Qualifications.AsNoTracking()
            .Include(x => x.ExpertProfile)
            .Where(x => x.Status == status)
            .OrderBy(x => x.SubmittedAt)
            .ToListAsync(ct);

    public Task<DateTimeOffset?> ApprovedAtAsync(Guid qualificationId, CancellationToken ct) =>
        db
            .QualificationEvents.Where(x =>
                x.QualificationId == qualificationId
                && x.ToStatus == QualificationStatus.ApprovedForService
            )
            .MaxAsync(x => (DateTimeOffset?)x.CreatedAt, ct);

    public async Task<IReadOnlyList<QualificationEvent>> ListEventsAsync(
        Guid qualificationId,
        CancellationToken ct
    ) =>
        await db
            .QualificationEvents.AsNoTracking()
            .Where(x => x.QualificationId == qualificationId)
            .OrderBy(x => x.CreatedAt)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<ExpertServiceQualification>> ListMarketplaceCandidatesAsync(
        string? serviceCode,
        Guid? profileId,
        CancellationToken ct
    ) =>
        await db
            .Qualifications.AsNoTracking()
            .Include(x => x.ExpertProfile)
            .Where(x =>
                x.Status == QualificationStatus.ApprovedForService
                && x.AcceptingRequests
                && (
                    signing == null
                    || !signing.Enabled
                    || db.Set<ExpertAgreement>()
                        .Any(a =>
                            a.ProfileId == x.ExpertProfileId
                            && a.UserId == x.ExpertProfile.UserId
                            && a.Version == Caps.Expert.Application.Common.DemoTerms.Version
                            && a.SignedAt != null
                        )
                )
                && (serviceCode == null || x.ServiceCode == serviceCode)
                && (profileId == null || x.ExpertProfileId == profileId)
            )
            .ToListAsync(ct);

    public async Task<bool> TryClaimAsync(
        ExpertServiceQualification qualification,
        Guid reviewerUserId,
        DateTimeOffset now,
        DateTimeOffset expiredBefore,
        CancellationToken ct
    )
    {
        // One conditional UPDATE, never read-then-write: the row is only taken while it is still free
        var updated = await db
            .Qualifications.Where(x =>
                x.Id == qualification.Id
                && x.Status == QualificationStatus.CompetencyReview
                && (
                    x.ClaimedByUserId == null
                    || x.ClaimedByUserId == reviewerUserId
                    || x.ClaimedAt <= expiredBefore
                )
            )
            .ExecuteUpdateAsync(
                s =>
                    s.SetProperty(x => x.ClaimedByUserId, reviewerUserId)
                        .SetProperty(x => x.ClaimedAt, now)
                        .SetProperty(x => x.UpdatedAt, now),
                ct
            );
        if (updated == 0)
            return false;
        await db.Entry(qualification).ReloadAsync(ct);
        return true;
    }

    public void Add(ExpertServiceQualification qualification) =>
        db.Qualifications.Add(qualification);

    public void AddEvent(QualificationEvent qualificationEvent) =>
        db.QualificationEvents.Add(qualificationEvent);
}

/// <summary>EF Core store for Gate 2 per-competency results and the files they cite.</summary>
public sealed class CompetencyAssessmentRepository(ExpertDbContext db)
    : ICompetencyAssessmentRepository
{
    public async Task<IReadOnlyList<CompetencyAssessment>> ListLatestAsync(
        Guid qualificationId,
        CancellationToken ct
    )
    {
        var rows = db
            .CompetencyAssessments.AsNoTracking()
            .Where(x => x.QualificationId == qualificationId);
        var latest = await rows.MaxAsync(x => (DateTimeOffset?)x.CreatedAt, ct);
        if (latest == null)
            return [];
        var results = await rows.Where(x => x.CreatedAt == latest)
            .Include(x => x.Evidence)
            .ToListAsync(ct);
        return results.OrderBy(x => Array.IndexOf(CompetencyCriteria.Codes, x.Competency)).ToList();
    }

    public void AddRange(IEnumerable<CompetencyAssessment> assessments) =>
        db.CompetencyAssessments.AddRange(assessments);
}

/// <summary>EF Core store for the files a qualification can rely on.</summary>
public sealed class QualificationEvidenceRepository(ExpertDbContext db)
    : IQualificationEvidenceRepository
{
    public async Task<IReadOnlyList<ExpertEvidence>> ListAsync(
        ExpertServiceQualification qualification,
        CancellationToken ct
    )
    {
        var files = await Usable(qualification).AsNoTracking().ToListAsync(ct);
        return files.OrderBy(x => x.QualificationId != null).ThenBy(x => x.CreatedAt).ToList();
    }

    public Task<int> CountAddedAsync(Guid qualificationId, CancellationToken ct) =>
        db.ExpertEvidences.CountAsync(x => x.QualificationId == qualificationId, ct);

    public Task<bool> AnyAddedAfterAsync(
        Guid qualificationId,
        DateTimeOffset since,
        CancellationToken ct
    ) =>
        db.ExpertEvidences.AnyAsync(
            x => x.QualificationId == qualificationId && x.CreatedAt > since,
            ct
        );

    public Task<ExpertEvidence?> FindAsync(
        Guid evidenceId,
        ExpertServiceQualification qualification,
        CancellationToken ct
    ) => Usable(qualification).SingleOrDefaultAsync(x => x.Id == evidenceId, ct);

    // The Gate 1 application files plus those added for this qualification
    private IQueryable<ExpertEvidence> Usable(ExpertServiceQualification qualification) =>
        db.ExpertEvidences.Where(x =>
            x.QualificationId == qualification.Id
            || (x.QualificationId == null && x.ApplicationId == qualification.ApplicationId)
        );
}

/// <summary>EF Core store for platform fee history.</summary>
public sealed class PlatformFeeRepository(ExpertDbContext db) : IPlatformFeeRepository
{
    public Task<PlatformFee?> FindCurrentAsync(
        string serviceCode,
        DateTimeOffset now,
        CancellationToken ct
    ) =>
        InForce(now)
            .Where(f => f.ServiceCode == serviceCode)
            .OrderByDescending(f => f.EffectiveFrom)
            .FirstOrDefaultAsync(ct);

    // ponytail: latest row per service via GROUP BY; fine for a handful of services
    public async Task<IReadOnlyList<PlatformFee>> ListCurrentAsync(
        DateTimeOffset now,
        CancellationToken ct
    ) =>
        await InForce(now)
            .AsNoTracking()
            .GroupBy(f => f.ServiceCode)
            .Select(g => g.OrderByDescending(f => f.EffectiveFrom).First())
            .ToListAsync(ct);

    public async Task<IReadOnlyList<PlatformFee>> ListPendingAsync(
        string serviceCode,
        DateTimeOffset now,
        CancellationToken ct
    ) =>
        await db
            .PlatformFees.Where(f =>
                f.ServiceCode == serviceCode && f.CancelledAt == null && f.EffectiveFrom > now
            )
            .ToListAsync(ct);

    public async Task<IReadOnlyList<PlatformFee>> ListAllPendingAsync(
        DateTimeOffset now,
        CancellationToken ct
    ) =>
        await db
            .PlatformFees.AsNoTracking()
            .Where(f => f.CancelledAt == null && f.EffectiveFrom > now)
            .ToListAsync(ct);

    // Rates that took effect and were not cancelled before that
    private IQueryable<PlatformFee> InForce(DateTimeOffset now) =>
        db.PlatformFees.Where(f => f.CancelledAt == null && f.EffectiveFrom <= now);

    public void Add(PlatformFee fee) => db.PlatformFees.Add(fee);

    public async Task<IReadOnlyList<PlatformFee>> ListHistoryAsync(
        string serviceCode,
        CancellationToken ct
    ) =>
        await db
            .PlatformFees.AsNoTracking()
            .Where(f => f.ServiceCode == serviceCode)
            .OrderByDescending(f => f.EffectiveFrom)
            .ToListAsync(ct);
}

/// <summary>EF Core store for the services experts sell.</summary>
public sealed class ServiceOfferingRepository(ExpertDbContext db) : IServiceOfferingRepository
{
    public Task<ServiceOffering?> FindAsync(
        Guid profileId,
        string serviceCode,
        CancellationToken ct
    ) =>
        db.ServiceOfferings.SingleOrDefaultAsync(
            o => o.ExpertProfileId == profileId && o.ServiceCode == serviceCode,
            ct
        );

    public async Task<IReadOnlyList<ServiceOffering>> ListAsync(
        IReadOnlyCollection<Guid> profileIds,
        CancellationToken ct
    ) =>
        await db
            .ServiceOfferings.AsNoTracking()
            .Where(o => profileIds.Contains(o.ExpertProfileId))
            .OrderBy(o => o.ServiceCode)
            .ToListAsync(ct);

    public async Task<
        IReadOnlyList<(ServiceOffering Offering, ExpertProfile Expert)>
    > ListByServiceAsync(string serviceCode, CancellationToken ct)
    {
        var rows = await db
            .ServiceOfferings.Where(o => o.ServiceCode == serviceCode)
            .Join(db.ExpertProfiles, o => o.ExpertProfileId, p => p.Id, (o, p) => new { o, p })
            .Where(x => x.p.ContactEmail != null)
            .ToListAsync(ct);
        return rows.ConvertAll(x => (x.o, x.p));
    }

    public async Task<
        IReadOnlyList<(ServiceOffering Offering, ExpertProfile Expert, string ServiceName)>
    > ListPricedOutsideAsync(long minFee, long maxFee, CancellationToken ct)
    {
        var rows = await db
            .ServiceOfferings.Where(o => o.Fee < minFee || o.Fee > maxFee)
            .Join(db.ExpertProfiles, o => o.ExpertProfileId, p => p.Id, (o, p) => new { o, p })
            .Where(x => x.p.ContactEmail != null)
            .Join(
                db.ServiceCatalog,
                x => x.o.ServiceCode,
                s => s.Code,
                (x, s) =>
                    new
                    {
                        x.o,
                        x.p,
                        s.Name,
                    }
            )
            .ToListAsync(ct);
        return rows.ConvertAll(x => (x.o, x.p, x.Name));
    }

    public async Task<IReadOnlyList<ServiceOfferingChange>> ListChangesAsync(
        Guid profileId,
        string serviceCode,
        CancellationToken ct
    ) =>
        await db
            .ServiceOfferingChanges.AsNoTracking()
            .Where(x => x.ExpertProfileId == profileId && x.ServiceCode == serviceCode)
            .OrderByDescending(x => x.ChangedAt)
            .ToListAsync(ct);

    public void Add(ServiceOffering offering) => db.ServiceOfferings.Add(offering);

    public void AddChange(ServiceOfferingChange change) => db.ServiceOfferingChanges.Add(change);

    public Task<DocumentTypeOffer?> FindTypeAsync(
        Guid profileId,
        string serviceCode,
        string documentType,
        CancellationToken ct
    ) =>
        db.DocumentTypeOffers.SingleOrDefaultAsync(
            x =>
                x.ExpertProfileId == profileId
                && x.ServiceCode == serviceCode
                && x.DocumentType == documentType,
            ct
        );

    public async Task<IReadOnlyList<DocumentTypeOffer>> ListTypesAsync(
        IReadOnlyCollection<Guid> profileIds,
        CancellationToken ct
    ) =>
        await db
            .DocumentTypeOffers.AsNoTracking()
            .Where(x => profileIds.Contains(x.ExpertProfileId))
            .OrderBy(x => x.DocumentType)
            .ToListAsync(ct);

    public void AddType(DocumentTypeOffer type) => db.DocumentTypeOffers.Add(type);

    public async Task<
        IReadOnlyList<(DocumentTypeOffer Type, ExpertProfile Expert)>
    > ListTakingTypeAsync(string documentType, CancellationToken ct)
    {
        var rows = await db
            .DocumentTypeOffers.AsNoTracking()
            .Where(x => x.DocumentType == documentType && x.Accepting && x.Fee != null)
            .Join(db.ExpertProfiles, o => o.ExpertProfileId, p => p.Id, (o, p) => new { o, p })
            .Where(x => x.p.ContactEmail != null)
            .ToListAsync(ct);
        return rows.ConvertAll(x => (x.o, x.p));
    }

    public async Task<IReadOnlyList<DocumentTypeOfferChange>> ListTypeChangesAsync(
        Guid profileId,
        string serviceCode,
        CancellationToken ct
    ) =>
        await db
            .DocumentTypeOfferChanges.AsNoTracking()
            .Where(x => x.ExpertProfileId == profileId && x.ServiceCode == serviceCode)
            .OrderByDescending(x => x.ChangedAt)
            .ToListAsync(ct);

    public void AddTypeChange(DocumentTypeOfferChange change) =>
        db.DocumentTypeOfferChanges.Add(change);
}

/// <summary>EF Core store for policy values changed by a System Admin and their history.</summary>
public sealed class PolicySettingRepository(ExpertDbContext db) : IPolicySettingRepository
{
    public async Task<IReadOnlyList<PolicySetting>> ListAsync(CancellationToken ct) =>
        await db.PolicySettings.ToListAsync(ct);

    public async Task<IReadOnlyList<PolicySettingChange>> ListChangesAsync(
        int limit,
        CancellationToken ct
    ) =>
        await db
            .PolicySettingChanges.AsNoTracking()
            .OrderByDescending(x => x.ChangedAt)
            .Take(limit)
            .ToListAsync(ct);

    public void Add(PolicySetting setting) => db.PolicySettings.Add(setting);

    public void AddChange(PolicySettingChange change) => db.PolicySettingChanges.Add(change);
}

/// <summary>EF Core store for the claim history of reviews.</summary>
public sealed class ReviewClaimEventRepository(ExpertDbContext db) : IReviewClaimEventRepository
{
    public async Task<IReadOnlyList<ReviewClaimEvent>> ListAsync(
        string gate,
        Guid reviewId,
        CancellationToken ct
    ) =>
        await db
            .ReviewClaimEvents.AsNoTracking()
            .Where(x => x.Gate == gate && x.ReviewId == reviewId)
            .OrderBy(x => x.CreatedAt)
            .ToListAsync(ct);

    public void Add(ReviewClaimEvent claimEvent) => db.ReviewClaimEvents.Add(claimEvent);
}

/// <summary>EF Core store for the reviewers this service has seen.</summary>
public sealed class KnownReviewerRepository(ExpertDbContext db) : IKnownReviewerRepository
{
    public Task<KnownReviewer?> FindAsync(Guid userId, CancellationToken ct) =>
        db.KnownReviewers.SingleOrDefaultAsync(x => x.UserId == userId, ct);

    public async Task<IReadOnlyDictionary<Guid, string?>> FindEmailsAsync(
        IReadOnlyCollection<Guid> userIds,
        CancellationToken ct
    ) =>
        await db
            .KnownReviewers.AsNoTracking()
            .Where(x => userIds.Contains(x.UserId))
            .ToDictionaryAsync(x => x.UserId, x => x.Email, ct);

    public async Task<IReadOnlyList<KnownReviewer>> ListAsync(CancellationToken ct) =>
        await db.KnownReviewers.AsNoTracking().OrderBy(x => x.Email).ToListAsync(ct);

    public void Add(KnownReviewer reviewer) => db.KnownReviewers.Add(reviewer);
}

/// <summary>EF Core store for files tied to competencies and the expert's descriptions.</summary>
public sealed class CompetencyEvidenceRepository(ExpertDbContext db) : ICompetencyEvidenceRepository
{
    public async Task<IReadOnlyList<CompetencyEvidenceLink>> ListLinksAsync(
        Guid qualificationId,
        CancellationToken ct
    ) =>
        await db
            .CompetencyEvidenceLinks.AsNoTracking()
            .Where(x => x.QualificationId == qualificationId)
            .OrderBy(x => x.CreatedAt)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<CompetencyEvidenceLink>> ListLinksForEvidenceAsync(
        Guid evidenceId,
        CancellationToken ct
    ) => await db.CompetencyEvidenceLinks.Where(x => x.EvidenceId == evidenceId).ToListAsync(ct);

    public async Task<IReadOnlyList<CompetencyDescription>> ListDescriptionsAsync(
        Guid qualificationId,
        CancellationToken ct
    ) =>
        await db
            .CompetencyDescriptions.AsNoTracking()
            .Where(x => x.QualificationId == qualificationId)
            .ToListAsync(ct);

    public Task<CompetencyDescription?> FindDescriptionAsync(
        Guid qualificationId,
        string competency,
        CancellationToken ct
    ) =>
        db.CompetencyDescriptions.SingleOrDefaultAsync(
            x => x.QualificationId == qualificationId && x.Competency == competency,
            ct
        );

    public void AddLinks(IEnumerable<CompetencyEvidenceLink> links) =>
        db.CompetencyEvidenceLinks.AddRange(links);

    public void RemoveLinks(IEnumerable<CompetencyEvidenceLink> links) =>
        db.CompetencyEvidenceLinks.RemoveRange(links);

    public void AddDescription(CompetencyDescription description) =>
        db.CompetencyDescriptions.Add(description);

    public void RemoveDescription(CompetencyDescription description) =>
        db.CompetencyDescriptions.Remove(description);
}
