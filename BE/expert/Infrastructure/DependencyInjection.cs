using Caps.Common.Application;
using Caps.Common.Persistence;
using Caps.Expert.Domain.Profiles;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Infrastructure.Ai;
using Caps.Expert.Infrastructure.Jobs;
using Caps.Expert.Infrastructure.Messaging;
using Caps.Expert.Infrastructure.Persistence;
using Caps.Expert.Infrastructure.Storage;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Caps.Expert.Infrastructure;

/// <summary>Registers the expert adapters: database, repositories and object storage.</summary>
public static class DependencyInjection
{
    /// <summary>
    /// Persistence and storage behind the application ports. Expects StorageOptions and TimeProvider
    /// to be registered by the host.
    /// </summary>
    public static IServiceCollection AddExpertInfrastructure(
        this IServiceCollection services,
        string connectionString
    )
    {
        services.AddScoped<ISignedRegister, SignedRegister>();
        services.AddServiceDatabase<ExpertDbContext>(
            connectionString,
            "Expert",
            ExpertDbContext.Schema
        );
        services.AddRealtimeChanges<ExpertDbContext>(
            (entity, send) =>
            {
                if (entity is ExpertViolation)
                    send("expert.excuses", Permission.ExpertApprove);
            }
        );
        services.AddScoped<IApplicantLock, ApplicantLock>();
        services.AddSingleton(sp => new DemoSigningSettings(
            sp.GetService<Microsoft.Extensions.Hosting.IHostEnvironment>()?.EnvironmentName
                == "Development"
                && sp.GetService<IConfiguration>()?.GetValue<bool>("ExpertDemoSigning") == true
        ));
        services.AddScoped<IExpertAgreements, ExpertAgreements>();
        services.AddScoped<Caps.Expert.Application.Features.Availability.ExpertSigning>();
        services.AddScoped<IExpertProfileRepository, ExpertProfileRepository>();
        services.AddScoped<IExpertCaseSlots, ExpertCaseSlots>();
        services.AddScoped<IExpertCaseRatings, ExpertCaseRatings>();
        services.AddScoped<IExpertViolations, ExpertViolations>();
        services.AddScoped<IFieldChangeRequests, FieldChangeRequests>();
        services.AddScoped<IExpertApplicationRepository, ExpertApplicationRepository>();
        services.AddScoped<IReviewQueueReader, ReviewQueueReader>();
        services.AddScoped<IExpertStatsReader, ExpertStatsReader>();
        services.AddScoped<IManagedExpertReader, ManagedExpertReader>();
        services.AddScoped<IExpertEvidenceRepository, ExpertEvidenceRepository>();
        services.AddScoped<IIdentityHoldRepository, IdentityHoldRepository>();
        services.AddScoped<IIdentityDocumentRepository, IdentityDocumentRepository>();
        services.AddScoped<IEligibilityCheckRepository, EligibilityCheckRepository>();
        services.AddScoped<IServiceCatalogRepository, ServiceCatalogRepository>();
        services.AddScoped<IQualificationRepository, QualificationRepository>();
        services.AddScoped<ICompetencyAssessmentRepository, CompetencyAssessmentRepository>();
        services.AddScoped<IQualificationEvidenceRepository, QualificationEvidenceRepository>();
        services.AddScoped<IPlatformFeeRepository, PlatformFeeRepository>();
        services.AddScoped<IServiceOfferingRepository, ServiceOfferingRepository>();
        services.AddScoped<IExpertNotificationOutbox, ExpertNotificationOutbox>();
        services.AddScoped<IAuditTrail, AuditTrailWriter>();
        services.AddScoped<IPolicySettingRepository, PolicySettingRepository>();
        services.AddScoped<IExpertPolicyProvider, ExpertPolicyProvider>();
        services.AddScoped<IReviewClaimEventRepository, ReviewClaimEventRepository>();
        services.AddScoped<IKnownReviewerRepository, KnownReviewerRepository>();
        services.AddScoped<ICompetencyEvidenceRepository, CompetencyEvidenceRepository>();
        services.AddScoped<IScreeningRepository, ScreeningRepository>();
        services.AddSingleton<EvidenceScreeningWakeup>();
        services.AddSingleton<IScreeningWakeup>(sp =>
            sp.GetRequiredService<EvidenceScreeningWakeup>()
        );
        services.AddHostedService<ViolationSuspensionJob>();
        services.AddHostedService<IdentityDocumentSweepJob>();
        services.AddSingleton(sp => new ManagedFileScan(
            sp.GetRequiredService<IConfiguration>(),
            "expert",
            """
            SELECT file_url AS object_key FROM expert.expert_evidence
            UNION
            SELECT item->>'StorageKey' FROM expert.expert_violation
            CROSS JOIN LATERAL jsonb_array_elements(COALESCE(excuse_files, '[]'::jsonb)) AS item
            """
        ));
        services.AddSingleton<S3ObjectStorage>();
        services.AddSingleton<IObjectStorage>(sp => sp.GetRequiredService<S3ObjectStorage>());
        services.AddSingleton<IIdentityDocumentStorage, IdentityDocumentStorage>();
        ManagedFileScan.AddBackfill<S3ObjectStorage>(
            services,
            (storage, key, ct) => storage.OpenForBackfillAsync(key, ct)
        );
        return services;
    }
}
