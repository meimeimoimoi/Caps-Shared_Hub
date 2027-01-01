using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Common.Persistence;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Clients;
using Caps.Workflow.Infrastructure.Documents;
using Caps.Workflow.Infrastructure.Integrations;
using Caps.Workflow.Infrastructure.Jobs;
using Caps.Workflow.Infrastructure.Persistence;
using Caps.Workflow.Infrastructure.Persistence.Repositories;
using Caps.Workflow.Infrastructure.Security;
using Caps.Workflow.Infrastructure.Storage;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Caps.Workflow.Infrastructure;

/// <summary>Registers the workflow adapters, starting with its database.</summary>
public static class DependencyInjection
{
    /// <summary>The workflow database (shared unit of work, readiness check) behind the application ports.</summary>
    public static IServiceCollection AddWorkflowInfrastructure(
        this IServiceCollection services,
        string connectionString,
        IConfiguration configuration
    )
    {
        services.AddScoped<ISignedRegister, SignedRegister>();
        services.AddServiceDatabase<WorkflowDbContext>(
            connectionString,
            "Workflow",
            "workspace",
            "review"
        );
        services.AddRealtimeChanges<WorkflowDbContext>(
            (entity, send) =>
            {
                if (entity is ReviewDispute or DisputeFileAccess)
                    send("workflow.disputes", Permission.DisputeResolve);
                if (entity is CompensationClaim)
                    send("workflow.claims", Permission.DisputeResolve);
                if (entity is ExpertReport)
                    send("workflow.reports", Permission.DisputeResolve);
                if (entity is ChatAnswerReport)
                    send("workflow.chat-reports", Permission.DisputeResolve);
            },
            (entity, send) =>
            {
                if (entity is CaseReadMarker marker)
                    send("workflow.unread", marker.UserId);
                if (entity is ReviewCase review)
                {
                    send("workflow.case", review.RequesterUserId);
                    send("workflow.case", review.ExpertUserId);
                }
            }
        );

        // Repositories
        // Fixed solar holidays as MM-dd under WorkCalendar:Holidays, every year; Saturdays and Sundays never count
        services.AddSingleton(
            new WorkCalendar(
                configuration.GetSection("WorkCalendar:Holidays").Get<string[]>() ?? []
            )
        );
        services.AddScoped<IReviewCaseRepository, ReviewCaseRepository>();
        services.AddScoped<IReviewCaseLookup, ReviewCaseRepository>();
        services.AddScoped<ICaseMessageRepository, CaseMessageRepository>();
        services.AddScoped<ICaseReadMarkerRepository, CaseReadMarkerRepository>();
        services.AddScoped<IConversationRepository, ConversationRepository>();
        services.AddScoped<IFileActivity, FileActivity>();
        services.AddScoped<IChatActivity, ChatActivity>();
        services.AddScoped<IChatMessageRepository, ChatMessageRepository>();
        services.AddScoped<IChatAnswerReportRepository, ChatAnswerReportRepository>();
        services.AddSingleton<TaxProfileProtection>();
        services.AddSingleton(sp =>
            WorkflowContentProtection.FromConfiguration(
                configuration,
                sp.GetRequiredService<Microsoft.Extensions.Hosting.IHostEnvironment>()
            )
        );
        services.AddScoped<IUserTaxProfileRepository, UserTaxProfileRepository>();
        services.AddScoped<IAiQuotaRepository, AiQuotaRepository>();
        services.AddScoped<IAiBillingSwitchRepository, AiBillingSwitchRepository>();
        services.AddScoped<IAiUsageRepository, AiUsageRepository>();
        services.AddScoped<IDocumentRepository, DocumentRepository>();
        services.AddScoped<IDocumentVersionRepository, DocumentVersionRepository>();
        services.AddScoped<IDocumentDeletion, DocumentDeletion>();
        services.AddScoped<IInputSnapshotRepository, InputSnapshotRepository>();
        services.AddScoped<IInfoRequestRepository, InfoRequestRepository>();
        services.AddScoped<IReviewDisputeRepository, ReviewDisputeRepository>();
        services.AddScoped<IAssignedDisputeLookup, ReviewDisputeRepository>();
        services.AddScoped<IDisputeFileRepository, DisputeFileRepository>();
        services.AddScoped<Caps.Workflow.Application.Features.Disputes.DisputeFiles>();
        services.AddScoped<IDisputeOriginalAccess, RedisDisputeOriginalAccess>();
        services.AddScoped<ICompensationClaimRepository, CompensationClaimRepository>();
        services.AddScoped<ICaseEvidenceRepository, CaseEvidenceRepository>();
        services.AddScoped<IExpertReportRepository, ExpertReportRepository>();
        services.AddScoped<IReviewAttachmentRepository, ReviewAttachmentRepository>();
        services.AddSingleton(sp => new ManagedFileScan(
            sp.GetRequiredService<IConfiguration>(),
            "workspace",
            """
            SELECT file_url AS object_key FROM workspace.document_version
            UNION SELECT file_key FROM workspace.template_version
            UNION SELECT file_url FROM review.review_attachment
            """
        ));
        services.AddSingleton<S3ObjectStorage>();
        services.AddSingleton<IObjectStorage>(sp => sp.GetRequiredService<S3ObjectStorage>());
        ManagedFileScan.AddBackfill<S3ObjectStorage>(
            services,
            (storage, key, ct) => storage.OpenForBackfillAsync(key, ct)
        );
        services.AddSingleton<IDocumentFileExporter, DocumentFileExporter>();
        services.AddSingleton<ITemplateFileInspector, TemplateFileInspector>();
        services.AddScoped<ITemplateRepository, TemplateRepository>();
        services.AddScoped<IReviewChecklistRepository, ReviewChecklistRepository>();

        // RAG query HTTP client
        var ragServiceBaseUrl = configuration["Services:RagQuery"] ?? "http://rag-query:5104";
        var ragInternalKey = configuration["Services:RagQueryInternalKey"];
        services.AddHttpClient<IRagQueryClient, RagQueryClient>(client =>
        {
            client.BaseAddress = new Uri(ragServiceBaseUrl);
            client.Timeout = TimeSpan.FromSeconds(90);
            if (!string.IsNullOrWhiteSpace(ragInternalKey))
            {
                client.DefaultRequestHeaders.Add(ServiceCalls.KeyHeader, ragInternalKey);
            }
        });

        // Python AI drafting HTTP client
        var aiServiceBaseUrl = configuration["Services:AiService"] ?? "http://ai-service:8000";
        var aiInternalKey = configuration["Services:AiServiceInternalKey"];
        var aiTimeoutSeconds = configuration.GetValue("Services:AiServiceTimeoutSeconds", 120);
        services.AddHttpClient<IAiDraftingClient, AiDraftingClient>(client =>
        {
            client.BaseAddress = new Uri(aiServiceBaseUrl);
            // Longer than the AI service's own draft limit (DRAFT_REQUEST_TIMEOUT_SECONDS), so its answer or
            // its timeout reaches the user instead of this client giving up first
            client.Timeout = TimeSpan.FromSeconds(aiTimeoutSeconds);
            if (!string.IsNullOrWhiteSpace(aiInternalKey))
            {
                client.DefaultRequestHeaders.Add(ServiceCalls.KeyHeader, aiInternalKey);
            }
        });

        return services;
    }

    /// <summary>
    /// HTTP clients for the expert and billing /internal endpoints. Expert:Url and Billing:Url are required;
    /// the keys (Expert:InternalKey, Billing:InternalKey) come from user-secrets or .env, and a missing key makes
    /// those calls answer 503.
    /// </summary>
    public static IServiceCollection AddWorkflowServiceLinks(
        this IServiceCollection services,
        IConfiguration config
    )
    {
        services.AddHttpClient<ExpertServiceClient>(http => Link(http, config, "Expert"));
        services.AddScoped<IExpertOfferings>(sp => sp.GetRequiredService<ExpertServiceClient>());
        services.AddScoped<IExpertSlots>(sp => sp.GetRequiredService<ExpertServiceClient>());
        services.AddScoped<IExpertRatings>(sp => sp.GetRequiredService<ExpertServiceClient>());
        services.AddScoped<IExpertContacts>(sp => sp.GetRequiredService<ExpertServiceClient>());
        services.AddHttpClient<BillingServiceClient>(http => Link(http, config, "Billing"));
        services.AddScoped<IEscrows>(sp => sp.GetRequiredService<BillingServiceClient>());
        services.AddScoped<ICaseFeePayments>(sp => sp.GetRequiredService<BillingServiceClient>());
        services.AddScoped<IAiCredits>(sp => sp.GetRequiredService<BillingServiceClient>());
        // The expiry jobs refund and settle through these links
        services.AddHostedService<ReviewCaseExpiryJob>();
        services.AddHostedService<ChatClarificationExpiryJob>();
        return services;
    }

    // No automatic retry: the user's retry is safe because every internal call is idempotent
    private static void Link(HttpClient http, IConfiguration config, string service)
    {
        var url =
            config[$"{service}:Url"]
            ?? throw new InvalidOperationException($"{service}:Url is not configured.");
        http.BaseAddress = new Uri(url.TrimEnd('/') + "/");
        http.Timeout = TimeSpan.FromSeconds(10);
        var key = config[$"{service}:InternalKey"];
        if (!string.IsNullOrEmpty(key))
        {
            http.DefaultRequestHeaders.Add(ServiceCalls.KeyHeader, key);
        }
    }
}
