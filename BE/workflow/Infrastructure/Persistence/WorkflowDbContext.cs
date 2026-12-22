using System.Text.Json;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Messaging;
using Caps.Workflow.Infrastructure.Security;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>The workflow service's database: documents and AI chats (schema workspace) and expert reviews (schema review).</summary>
public sealed class WorkflowDbContext(
    DbContextOptions<WorkflowDbContext> options,
    WorkflowContentProtection? contentProtection = null
) : DbContext(options)
{
    // Workspace schema
    public DbSet<Template> Templates => Set<Template>();
    public DbSet<TemplateVersion> TemplateVersions => Set<TemplateVersion>();
    public DbSet<Conversation> Conversations => Set<Conversation>();
    public DbSet<ChatMessage> ChatMessages => Set<ChatMessage>();
    public DbSet<ChatAnswerReport> ChatAnswerReports => Set<ChatAnswerReport>();
    public DbSet<AiQuota> AiQuotas => Set<AiQuota>();
    public DbSet<AiUsage> AiUsages => Set<AiUsage>();
    public DbSet<AiBillingSwitch> AiBillingSwitches => Set<AiBillingSwitch>();
    internal DbSet<UserTaxProfileRow> UserTaxProfiles => Set<UserTaxProfileRow>();
    public DbSet<Document> Documents => Set<Document>();
    public DbSet<InputSnapshot> InputSnapshots => Set<InputSnapshot>();
    public DbSet<DocumentVersion> DocumentVersions => Set<DocumentVersion>();

    // Review schema
    public DbSet<ReviewCase> ReviewCases => Set<ReviewCase>();
    public DbSet<ReviewChecklist> ReviewChecklists => Set<ReviewChecklist>();
    public DbSet<ReviewTask> ReviewTasks => Set<ReviewTask>();
    public DbSet<InfoRequest> InfoRequests => Set<InfoRequest>();
    public DbSet<ReviewDispute> ReviewDisputes => Set<ReviewDispute>();
    public DbSet<OutcomeReview> OutcomeReviews => Set<OutcomeReview>();
    public DbSet<CompensationClaim> CompensationClaims => Set<CompensationClaim>();
    public DbSet<ExpertReport> ExpertReports => Set<ExpertReport>();
    public DbSet<ReviewAttachment> ReviewAttachments => Set<ReviewAttachment>();
    public DbSet<ReviewStatusHistory> ReviewStatusHistories => Set<ReviewStatusHistory>();
    public DbSet<CaseFileOpen> CaseFileOpens => Set<CaseFileOpen>();
    public DbSet<CaseMessage> CaseMessages => Set<CaseMessage>();
    public DbSet<CaseReadMarker> CaseReadMarkers => Set<CaseReadMarker>();
    public DbSet<EventOutboxEntry> EventOutbox => Set<EventOutboxEntry>();

    private readonly WorkflowContentProtection protection = contentProtection ?? new(null);

    private ValueConverter<string, string> Protect(string purpose, bool json = false)
    {
        var codec = protection;
        return new ValueConverter<string, string>(
            value => codec.ProtectColumn(value, purpose, json),
            value => codec.ReadColumn(value, purpose, json)
        );
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasDefaultSchema("workspace");

        // User ids are plain columns: users live in the auth service,
        // so there are no cross-service foreign keys and each service migrates on its own.

        // ------------------ WORKSPACE SCHEMA ------------------

        // Template
        modelBuilder.Entity<Template>(e =>
        {
            e.ToTable("template", "workspace");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.ExpertFields)
                .HasColumnName("expert_fields")
                .HasColumnType("text[]")
                .HasDefaultValueSql("'{}'::text[]")
                .IsRequired();
            e.Property(x => x.Code).HasColumnName("code").IsRequired();
            e.HasIndex(x => x.Code).IsUnique();
            e.Property(x => x.Name).HasColumnName("name").IsRequired();
            e.Property(x => x.Description).HasColumnName("description");
            e.Property(x => x.IsActive).HasColumnName("is_active").HasDefaultValue(true);
            e.Property(x => x.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()")
                .IsRequired();
        });

        // TemplateVersion
        modelBuilder.Entity<TemplateVersion>(e =>
        {
            e.ToTable("template_version", "workspace");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.TemplateId).HasColumnName("template_id");
            e.Property(x => x.VersionNo).HasColumnName("version_no");
            e.Property(x => x.TaxYear).HasColumnName("tax_year");
            e.Property(x => x.FieldSchema)
                .HasColumnName("field_schema")
                .HasColumnType("jsonb")
                .IsRequired();
            e.Property(x => x.Status).HasColumnName("status").HasDefaultValue("DRAFT").IsRequired();
            e.Property(x => x.CreatedBy).HasColumnName("created_by");
            e.Property(x => x.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()")
                .IsRequired();
            e.Property(x => x.Proposal)
                .HasColumnName("proposal")
                .HasColumnType("jsonb")
                .HasConversion(
                    x => JsonSerializer.Serialize(x, JsonSerializerOptions.Web),
                    x => JsonSerializer.Deserialize<TemplateProposal>(x, JsonSerializerOptions.Web)
                );
            e.Property(x => x.FileKey).HasColumnName("file_key");
            e.Property(x => x.LegalMetadata)
                .HasColumnName("legal_metadata")
                .HasColumnType("jsonb")
                .HasDefaultValueSql("'{}'::jsonb")
                .IsRequired();

            e.HasIndex(x => new { x.TemplateId, x.VersionNo }).IsUnique();

            e.HasOne(x => x.Template)
                .WithMany(t => t.Versions)
                .HasForeignKey(x => x.TemplateId)
                .HasConstraintName("fk_template_version_24");
        });

        // Conversation
        modelBuilder.Entity<Conversation>(e =>
        {
            e.ToTable("conversation", "workspace");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.Title)
                .HasColumnName("title")
                .HasConversion((ValueConverter)Protect("workspace.conversation.title"));
            e.Property(x => x.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()")
                .IsRequired();
            e.Property(x => x.UpdatedAt)
                .HasColumnName("updated_at")
                .HasDefaultValueSql("now()")
                .IsRequired();

            e.HasIndex(x => new { x.UserId, x.UpdatedAt }).HasDatabaseName("ix_conversation_2");
        });

        // ChatMessage
        modelBuilder.Entity<ChatMessage>(e =>
        {
            e.ToTable("chat_message", "workspace");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.ConversationId).HasColumnName("conversation_id");
            e.Property(x => x.Sender).HasColumnName("sender").IsRequired();
            e.Property(x => x.Content)
                .HasColumnName("content")
                .HasConversion(Protect("workspace.chat_message.content"))
                .IsRequired();
            e.Property(x => x.PeriodStart).HasColumnName("period_start");
            e.Property(x => x.PeriodEnd).HasColumnName("period_end");
            e.Property(x => x.ScopeResult).HasColumnName("scope_result");
            e.Property(x => x.AnswerStatus).HasColumnName("answer_status");
            e.Property(x => x.Citations)
                .HasColumnName("citations")
                .HasColumnType("jsonb")
                .HasConversion(
                    (ValueConverter)Protect("workspace.chat_message.citations", json: true)
                );
            e.Property(x => x.RootQuestionId).HasColumnName("root_question_id");
            e.Property(x => x.ClarificationRound)
                .HasColumnName("clarification_round")
                .HasDefaultValue(0)
                .IsRequired();
            e.Property(x => x.ClarificationDeadline).HasColumnName("clarification_deadline");
            e.Property(x => x.ClarificationResolvedAt).HasColumnName("clarification_resolved_at");
            e.Property(x => x.ClosureReason).HasColumnName("closure_reason").HasMaxLength(64);
            e.Property(x => x.MissingInformationSummary)
                .HasColumnName("missing_information_summary");
            e.Property(x => x.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()")
                .IsRequired();

            e.HasIndex(x => new { x.ConversationId, x.CreatedAt })
                .HasDatabaseName("ix_chat_message_2");
            e.HasIndex(x => x.ClarificationDeadline)
                .HasFilter(
                    "answer_status = 'NEED_CLARIFICATION' AND clarification_resolved_at IS NULL AND clarification_deadline IS NOT NULL"
                )
                .HasDatabaseName("ix_chat_message_clarification_due");

            e.HasOne(x => x.Conversation)
                .WithMany(c => c.Messages)
                .HasForeignKey(x => x.ConversationId)
                .OnDelete(DeleteBehavior.Cascade)
                .HasConstraintName("fk_chat_message_27");
        });

        // AiQuota
        modelBuilder.Entity<AiQuota>(e =>
        {
            e.ToTable("ai_quota", "workspace");
            e.HasKey(x => x.UserId);
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.Balance).HasColumnName("balance").HasDefaultValue(10);
            e.Property(x => x.UpdatedAt)
                .HasColumnName("updated_at")
                .HasDefaultValueSql("now()")
                .IsRequired();
        });

        // AiBillingSwitch: one row, written by admins
        modelBuilder.Entity<AiBillingSwitch>(e =>
        {
            e.ToTable("ai_billing_switch", "workspace");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id").ValueGeneratedNever();
            e.Property(x => x.Enabled).HasColumnName("enabled").IsRequired();
            e.Property(x => x.FreeQuotaEnabled)
                .HasColumnName("free_quota_enabled")
                .HasDefaultValue(false)
                .IsRequired();
            e.Property(x => x.InitialFreeQuota)
                .HasColumnName("initial_free_quota")
                .HasDefaultValue(10)
                .IsRequired();
            e.Property(x => x.ChatCreditCost)
                .HasColumnName("chat_credit_cost")
                .HasDefaultValue(1_000L)
                .IsRequired();
            e.Property(x => x.DraftCreditCost)
                .HasColumnName("draft_credit_cost")
                .HasDefaultValue(2_000L)
                .IsRequired();
            e.Property(x => x.UpdatedBy).HasColumnName("updated_by").IsRequired();
            e.Property(x => x.UpdatedAt).HasColumnName("updated_at").IsRequired();
        });

        // UserTaxProfile
        modelBuilder.Entity<UserTaxProfileRow>(e =>
        {
            e.ToTable(
                "user_tax_profiles",
                "workspace",
                t =>
                {
                    t.HasCheckConstraint(
                        "ck_user_tax_profiles_period",
                        "(default_period_start IS NULL AND default_period_end IS NULL) OR (default_period_start IS NOT NULL AND default_period_end IS NOT NULL AND default_period_start <= default_period_end)"
                    );
                    t.HasCheckConstraint(
                        "ck_user_tax_profiles_revenue_tier",
                        "revenue_tier IS NULL OR revenue_tier IN ('UNDER_3B', 'FROM_3B_TO_50B', 'OVER_50B')"
                    );
                    t.HasCheckConstraint(
                        UserTaxProfileRow.ProtectedConstraint,
                        UserTaxProfileRow.ProtectedCondition
                    );
                }
            );
            e.HasKey(x => x.UserId);
            e.Property(x => x.UserId).HasColumnName("user_id").ValueGeneratedNever();
            e.Property(x => x.DefaultPeriodStart).HasColumnName("default_period_start");
            e.Property(x => x.DefaultPeriodEnd).HasColumnName("default_period_end");
            e.Property(x => x.RevenueTier)
                .HasColumnName("revenue_tier")
                .HasMaxLength(UserTaxProfileRevenueTiers.MaxRevenueTierLength);
            e.Property(x => x.BusinessSector)
                .HasColumnName("business_sector")
                .HasMaxLength(UserTaxProfileRevenueTiers.MaxBusinessSectorLength);
            e.Property(x => x.EncryptedProfile).HasColumnName("encrypted_profile");
            e.Property(x => x.Version).HasColumnName("xmin").IsRowVersion();
            e.Property(x => x.UpdatedAt)
                .HasColumnName("updated_at")
                .HasDefaultValueSql("now()")
                .IsRequired();
        });

        // AiUsage
        modelBuilder.Entity<AiUsage>(e =>
        {
            e.ToTable("ai_usage", "workspace");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.ConversationId).HasColumnName("conversation_id");
            e.Property(x => x.QuestionId).HasColumnName("question_id");
            e.Property(x => x.PaidWith).HasColumnName("paid_with").IsRequired();
            e.Property(x => x.CreditHold).HasColumnName("credit_hold").HasDefaultValue(0L);
            e.Property(x => x.State)
                .HasColumnName("state")
                .HasDefaultValue("RESERVED")
                .IsRequired();
            e.Property(x => x.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()")
                .IsRequired();
            e.Property(x => x.UpdatedAt)
                .HasColumnName("updated_at")
                .HasDefaultValueSql("now()")
                .IsRequired();

            e.HasIndex(x => new { x.UserId, x.State }).HasDatabaseName("ix_ai_usage_2");

            e.HasOne(x => x.Conversation)
                .WithMany()
                .HasForeignKey(x => x.ConversationId)
                .HasConstraintName("fk_ai_usage_30");

            e.HasOne(x => x.Question)
                .WithMany()
                .HasForeignKey(x => x.QuestionId)
                .HasConstraintName("fk_ai_usage_31");
        });

        // Document
        modelBuilder.Entity<Document>(e =>
        {
            e.ToTable("document", "workspace");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.OwnerUserId).HasColumnName("owner_user_id");
            e.Property(x => x.Source)
                .HasColumnName("source")
                .HasDefaultValue("TEMPLATE")
                .IsRequired();
            e.Property(x => x.TemplateId).HasColumnName("template_id");
            e.Property(x => x.Title)
                .HasColumnName("title")
                .HasConversion(Protect("workspace.document.title"))
                .IsRequired();
            e.Property(x => x.PeriodStart).HasColumnName("period_start").IsRequired();
            e.Property(x => x.PeriodEnd).HasColumnName("period_end").IsRequired();
            e.Property(x => x.Status).HasColumnName("status").HasDefaultValue("DRAFT").IsRequired();
            e.Property(x => x.VerifiedVersionId).HasColumnName("verified_version_id");
            e.Property(x => x.Metadata)
                .HasColumnName("metadata")
                .HasColumnType("jsonb")
                .HasDefaultValue("{}")
                .IsRequired();
            e.Property(x => x.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()")
                .IsRequired();
            e.Property(x => x.UpdatedAt)
                .HasColumnName("updated_at")
                .HasDefaultValueSql("now()")
                .IsRequired();

            e.HasIndex(x => new { x.OwnerUserId, x.Status }).HasDatabaseName("ix_document_2");

            e.HasOne(x => x.Template)
                .WithMany()
                .HasForeignKey(x => x.TemplateId)
                .HasConstraintName("fk_document_33");
        });

        // InputSnapshot
        modelBuilder.Entity<InputSnapshot>(e =>
        {
            e.ToTable("input_snapshot", "workspace");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.DocumentId).HasColumnName("document_id");
            e.Property(x => x.VersionNo).HasColumnName("version_no");
            e.Property(x => x.Data)
                .HasColumnName("data")
                .HasColumnType("jsonb")
                .HasConversion(Protect("workspace.input_snapshot.data", json: true))
                .IsRequired();
            e.Property(x => x.CreatedBy).HasColumnName("created_by");
            e.Property(x => x.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()")
                .IsRequired();

            e.HasIndex(x => new { x.DocumentId, x.VersionNo }).IsUnique();
            e.HasAlternateKey(x => new { x.DocumentId, x.Id });

            e.HasOne(x => x.Document)
                .WithMany(d => d.InputSnapshots)
                .HasForeignKey(x => x.DocumentId)
                .HasConstraintName("fk_input_snapshot_34");
        });

        // DocumentVersion
        modelBuilder.Entity<DocumentVersion>(e =>
        {
            e.ToTable("document_version", "workspace");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.DocumentId).HasColumnName("document_id");
            e.Property(x => x.VersionNo).HasColumnName("version_no");
            e.Property(x => x.VersionType).HasColumnName("version_type").IsRequired();
            e.Property(x => x.InputSnapshotId).HasColumnName("input_snapshot_id");
            e.Property(x => x.TemplateVersionId).HasColumnName("template_version_id");
            e.Property(x => x.Citations)
                .HasColumnName("citations")
                .HasColumnType("jsonb")
                .HasConversion(
                    (ValueConverter)Protect("workspace.document_version.citations", json: true)
                );
            e.Property(x => x.DraftAssessment)
                .HasColumnName("draft_assessment")
                .HasConversion(
                    (ValueConverter)Protect("workspace.document_version.draft_assessment")
                );
            e.Property(x => x.DraftIssues)
                .HasColumnName("draft_issues")
                .HasColumnType("jsonb")
                .HasConversion(
                    (ValueConverter)Protect("workspace.document_version.draft_issues", json: true)
                );
            e.Property(x => x.ReviewCaseId).HasColumnName("review_case_id");
            e.Property(x => x.FileUrl).HasColumnName("file_url");
            e.Property(x => x.Content)
                .HasColumnName("content")
                .HasColumnType("jsonb")
                .HasConversion(Protect("workspace.document_version.content", json: true))
                .IsRequired();
            e.Property(x => x.ContentHash).HasColumnName("content_hash").IsRequired();
            e.Property(x => x.IsImmutable).HasColumnName("is_immutable");
            e.Property(x => x.CreatedBy).HasColumnName("created_by");
            e.Property(x => x.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()")
                .IsRequired();

            e.HasIndex(x => new { x.DocumentId, x.VersionNo }).IsUnique();
            e.HasAlternateKey(x => new { x.DocumentId, x.Id });
            e.HasIndex(x => x.ReviewCaseId).HasDatabaseName("ix_document_version_6");

            e.HasOne(x => x.Document)
                .WithMany(d => d.Versions)
                .HasForeignKey(x => x.DocumentId)
                .HasConstraintName("fk_document_version_36");

            e.HasOne(x => x.TemplateVersion)
                .WithMany()
                .HasForeignKey(x => x.TemplateVersionId)
                .HasConstraintName("fk_document_version_38");

            // Composite FK: (document_id, input_snapshot_id) -> input_snapshot (document_id, id)
            e.HasOne(x => x.InputSnapshot)
                .WithMany()
                .HasPrincipalKey(s => new { s.DocumentId, s.Id })
                .HasForeignKey(x => new { x.DocumentId, x.InputSnapshotId })
                .HasConstraintName("fk_document_version_39");
        });

        // Document (id, verified_version_id) -> DocumentVersion (document_id, id)
        modelBuilder.Entity<Document>(e =>
        {
            e.HasOne<DocumentVersion>()
                .WithMany()
                .HasPrincipalKey(v => new { v.DocumentId, v.Id })
                .HasForeignKey(d => new { d.Id, d.VerifiedVersionId })
                .HasConstraintName("fk_document_40");
        });

        // ------------------ REVIEW SCHEMA ------------------

        // ReviewChecklist
        modelBuilder.Entity<ReviewChecklist>(e =>
        {
            e.ToTable("review_checklist", "review");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.DocumentType)
                .HasColumnName("document_type")
                .HasMaxLength(32)
                .IsRequired();
            e.Property(x => x.TaxYear).HasColumnName("tax_year");
            e.Property(x => x.VersionNo).HasColumnName("version_no");
            e.Property(x => x.Status).HasColumnName("status").HasMaxLength(16).IsRequired();
            // The list is always replaced as a whole, so comparing references is enough to see a change
            e.Property(x => x.Items)
                .HasColumnName("items")
                .HasColumnType("jsonb")
                .HasConversion(
                    x => JsonSerializer.Serialize(x, JsonSerializerOptions.Web),
                    x => JsonSerializer.Deserialize<ChecklistItem[]>(x, JsonSerializerOptions.Web)!,
                    new ValueComparer<IReadOnlyList<ChecklistItem>>(
                        (a, b) => ReferenceEquals(a, b),
                        x => x.Count
                    )
                )
                .IsRequired();
            e.Property(x => x.UpdatedBy).HasColumnName("updated_by");
            e.Property(x => x.UpdatedAt).HasColumnName("updated_at");
            e.Property(x => x.PublishedBy).HasColumnName("published_by");
            e.Property(x => x.PublishedAt).HasColumnName("published_at");

            e.HasIndex(x => new
                {
                    x.DocumentType,
                    x.TaxYear,
                    x.VersionNo,
                })
                .IsUnique()
                .HasDatabaseName("ux_review_checklist_version");
            e.HasIndex(x => new { x.DocumentType, x.TaxYear })
                .IsUnique()
                .HasFilter($"status = '{TemplateVersionStatus.Published}'")
                .HasDatabaseName("ux_review_checklist_published");
        });

        // ReviewCase
        modelBuilder.Entity<ReviewCase>(e =>
        {
            // Backs ReviewCase.Request: the frozen offer must stay valid
            e.ToTable(
                "review_case",
                "review",
                t =>
                    t.HasCheckConstraint(
                        "ck_case_offer",
                        "fee > 0 AND platform_fee_pct BETWEEN 0 AND 99 AND turnaround_hours BETWEEN 1 AND 720"
                            + " AND late_penalty_hours >= 0 AND late_penalty_pct BETWEEN 0 AND 100"
                            + " AND late_cancel_hours BETWEEN late_penalty_hours AND 720"
                            + " AND no_response_days BETWEEN 1 AND 30"
                            + " AND no_response_refund_pct >= 0 AND no_response_expert_pct >= 0"
                            + " AND no_response_refund_pct + no_response_expert_pct <= 100"
                            + " AND no_delivery_refund_pct BETWEEN 0 AND 100"
                    )
            );
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.DocumentId).HasColumnName("document_id");
            e.Property(x => x.SourceVersionId).HasColumnName("source_version_id");
            e.Property(x => x.RequesterUserId).HasColumnName("requester_user_id");
            e.Property(x => x.RequesterEmail).HasColumnName("requester_email");
            e.Property(x => x.ExpertEmail).HasColumnName("expert_email");
            e.Property(x => x.ExpertProfileId).HasColumnName("expert_profile_id");
            e.Property(x => x.ExpertUserId).HasColumnName("expert_user_id");
            e.Property(x => x.SlotId).HasColumnName("slot_id");
            e.Property(x => x.ServiceOfferingId).HasColumnName("service_offering_id");
            e.Property(x => x.ServiceCode).HasColumnName("service_code").HasMaxLength(64);
            e.Property(x => x.Fee).HasColumnName("fee");
            e.Property(x => x.PlatformFeePct).HasColumnName("platform_fee_pct");
            e.Property(x => x.TurnaroundHours).HasColumnName("turnaround_hours");
            e.Property(x => x.LatePenaltyHours).HasColumnName("late_penalty_hours");
            e.Property(x => x.LatePenaltyPct).HasColumnName("late_penalty_pct");
            e.Property(x => x.LateCancelHours).HasColumnName("late_cancel_hours");
            e.Property(x => x.NoResponseDays).HasColumnName("no_response_days");
            e.Property(x => x.NoResponseRefundPct).HasColumnName("no_response_refund_pct");
            e.Property(x => x.NoResponseExpertPct).HasColumnName("no_response_expert_pct");
            e.Property(x => x.NoDeliveryRefundPct).HasColumnName("no_delivery_refund_pct");
            e.Property(x => x.LateRefundPct).HasColumnName("late_refund_pct");
            e.Property(x => x.DisputeRefundPct).HasColumnName("dispute_refund_pct");
            e.Property(x => x.ReviewedSplit).HasColumnName("reviewed_split").HasMaxLength(16);
            e.Property(x => x.Rating).HasColumnName("rating");
            e.Property(x => x.RatingComment).HasColumnName("rating_comment");
            e.Property(x => x.RatedAt).HasColumnName("rated_at");
            e.Property(x => x.ReminderSentAt).HasColumnName("reminder_sent_at");
            e.Property(x => x.InfoRequestCount).HasColumnName("info_request_count");
            e.Property(x => x.Dossier)
                .HasColumnName("dossier")
                .HasColumnType("jsonb")
                .HasConversion(
                    x => JsonSerializer.Serialize(x, JsonSerializerOptions.Web),
                    x => JsonSerializer.Deserialize<ReviewDossier>(x, JsonSerializerOptions.Web)!
                );
            e.Property(x => x.ProblemDescription)
                .HasColumnName("problem_description")
                .HasConversion(Protect("review.review_case.problem_description"))
                .IsRequired();
            e.Property(x => x.AgreedContractVersion)
                .HasColumnName("agreed_contract_version")
                .HasMaxLength(16);
            e.Property(x => x.ExpertContractVersion)
                .HasColumnName("expert_contract_version")
                .HasMaxLength(16);
            e.Property(x => x.DocumentType).HasColumnName("document_type").HasMaxLength(64);
            e.Property(x => x.ExpectedOutcome)
                .HasColumnName("expected_outcome")
                .HasConversion((ValueConverter)Protect("review.review_case.expected_outcome"));
            e.Property(x => x.Status)
                .HasColumnName("status")
                .HasDefaultValue("PENDING_EXPERT_RESPONSE")
                .IsRequired();
            e.Property(x => x.Result).HasColumnName("result");
            e.Property(x => x.CannotVerifyReason).HasColumnName("cannot_verify_reason");
            e.Property(x => x.ReviewSummary)
                .HasColumnName("review_summary")
                .HasConversion((ValueConverter)Protect("review.review_case.review_summary"));
            e.Property(x => x.RevisedContent)
                .HasColumnName("revised_content")
                .HasColumnType("jsonb")
                .HasConversion(
                    (ValueConverter)Protect("review.review_case.revised_content", json: true)
                );
            e.Property(x => x.Citations).HasColumnName("citations").IsRequired();
            e.Property(x => x.DeclineReason).HasColumnName("decline_reason");
            e.Property(x => x.TerminationReason).HasColumnName("termination_reason");
            e.Property(x => x.ResponseDeadline).HasColumnName("response_deadline").IsRequired();
            e.Property(x => x.AcceptedAt).HasColumnName("accepted_at");
            e.Property(x => x.PaymentDeadline).HasColumnName("payment_deadline");
            e.Property(x => x.PaidAt).HasColumnName("paid_at");
            e.Property(x => x.StartDeadline).HasColumnName("start_deadline");
            e.Property(x => x.StartedAt).HasColumnName("started_at");
            e.Property(x => x.DeliveryDeadline).HasColumnName("delivery_deadline");
            e.Property(x => x.DeliveredAt).HasColumnName("delivered_at");
            e.Property(x => x.ExtensionDays).HasColumnName("extension_days");
            e.Property(x => x.ExtensionReason).HasColumnName("extension_reason");
            e.Property(x => x.ExtensionRequestedAt).HasColumnName("extension_requested_at");
            e.Property(x => x.ExtensionDecision)
                .HasColumnName("extension_decision")
                .HasMaxLength(32);
            e.Property(x => x.ExtensionDecidedAt).HasColumnName("extension_decided_at");
            e.Property(x => x.AcceptanceDeadline).HasColumnName("acceptance_deadline");
            e.Property(x => x.FixItems)
                .HasColumnName("fix_items")
                .HasColumnType("jsonb")
                .HasConversion(
                    x => JsonSerializer.Serialize(x, JsonSerializerOptions.Web),
                    x => JsonSerializer.Deserialize<FixItem[]>(x, JsonSerializerOptions.Web)!,
                    // The case replaces the whole array, never an item in place
                    new ValueComparer<FixItem[]>(
                        (a, b) => a == b || (a != null && b != null && a.SequenceEqual(b)),
                        x => x.Length,
                        x => x
                    )
                );
            e.Property(x => x.FixRequestedAt).HasColumnName("fix_requested_at");
            e.Property(x => x.ClaimOpen).HasColumnName("claim_open").HasDefaultValue(false);
            e.Property(x => x.FixDeadline).HasColumnName("fix_deadline");
            e.Property(x => x.FixedAt).HasColumnName("fixed_at");
            e.Property(x => x.FixDraft).HasColumnName("fix_draft").HasColumnType("jsonb");
            e.Property(x => x.CompletedAt).HasColumnName("completed_at");
            e.Property(x => x.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()")
                .IsRequired();
            e.Property(x => x.UpdatedAt)
                .HasColumnName("updated_at")
                .HasDefaultValueSql("now()")
                .IsRequired();

            e.HasAlternateKey(x => new { x.DocumentId, x.Id });
            e.HasIndex(x => new { x.ExpertProfileId, x.Status })
                .HasDatabaseName("ix_review_case_4");
            e.HasIndex(x => new { x.RequesterUserId, x.Status })
                .HasDatabaseName("ix_review_case_6");
            e.HasIndex(x => new { x.ExpertUserId, x.Status }).HasDatabaseName("ix_review_case_7");
            // Same version booked twice at once; the per-document rule (BR-G02) locks the document when booking
            e.HasIndex(x => x.SourceVersionId)
                .IsUnique()
                .HasFilter($"status IN ('{string.Join("', '", ReviewCase.OpenStatuses)}')")
                .HasDatabaseName("ux_review_case_open");

            e.HasOne<Document>()
                .WithMany()
                .HasForeignKey(x => x.DocumentId)
                .HasConstraintName("fk_review_case_42");

            // Expert, slot and offering ids belong to the expert service: plain columns, no cross-service FKs

            // Composite FK: (document_id, source_version_id) -> document_version (document_id, id)
            e.HasOne<DocumentVersion>()
                .WithMany()
                .HasPrincipalKey(v => new { v.DocumentId, v.Id })
                .HasForeignKey(x => new { x.DocumentId, x.SourceVersionId })
                .HasConstraintName("fk_review_case_47");
        });

        // DocumentVersion (document_id, review_case_id) -> ReviewCase (document_id, id)
        modelBuilder.Entity<DocumentVersion>(e =>
        {
            e.HasOne<ReviewCase>()
                .WithMany()
                .HasPrincipalKey(r => new { r.DocumentId, r.Id })
                .HasForeignKey(v => new { v.DocumentId, v.ReviewCaseId })
                .HasConstraintName("fk_document_version_41");
        });

        // ReviewTask
        modelBuilder.Entity<ReviewTask>(e =>
        {
            e.ToTable("review_task", "review");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.ReviewCaseId).HasColumnName("review_case_id");
            e.Property(x => x.TaskCode).HasColumnName("task_code").IsRequired();
            e.Property(x => x.Status)
                .HasColumnName("status")
                .HasDefaultValue("PENDING")
                .IsRequired();
            e.Property(x => x.Note).HasColumnName("note");
            e.Property(x => x.UpdatedAt)
                .HasColumnName("updated_at")
                .HasDefaultValueSql("now()")
                .IsRequired();

            e.HasIndex(x => new { x.ReviewCaseId, x.TaskCode }).IsUnique();

            e.HasOne(x => x.ReviewCase)
                .WithMany(c => c.ReviewTasks)
                .HasForeignKey(x => x.ReviewCaseId)
                .HasConstraintName("fk_review_task_48");
        });

        // InfoRequest
        modelBuilder.Entity<InfoRequest>(e =>
        {
            e.ToTable("info_request", "review");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.ReviewCaseId).HasColumnName("review_case_id");
            e.Property(x => x.RequestedBy).HasColumnName("requested_by");
            e.Property(x => x.Message).HasColumnName("message").IsRequired();
            e.Property(x => x.DueAt).HasColumnName("due_at").IsRequired();
            e.Property(x => x.ResponseMessage).HasColumnName("response_message");
            e.Property(x => x.RespondedAt).HasColumnName("responded_at");
            e.Property(x => x.Status).HasColumnName("status").HasDefaultValue("OPEN").IsRequired();
            e.Property(x => x.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()")
                .IsRequired();

            e.HasAlternateKey(x => new { x.ReviewCaseId, x.Id });
            e.HasIndex(x => new { x.ReviewCaseId, x.Status }).HasDatabaseName("ix_info_request_2");

            e.HasOne(x => x.ReviewCase)
                .WithMany(c => c.InfoRequests)
                .HasForeignKey(x => x.ReviewCaseId)
                .HasConstraintName("fk_info_request_49");
        });

        // ReviewDispute
        modelBuilder.Entity<ReviewDispute>(e =>
        {
            e.ToTable(
                "review_dispute",
                "review",
                t =>
                    t.HasCheckConstraint("ck_review_dispute_refund", "refund_pct BETWEEN 0 AND 100")
            );
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.ReviewCaseId).HasColumnName("review_case_id");
            e.Property(x => x.Reason).HasColumnName("reason").HasMaxLength(64).IsRequired();
            e.Property(x => x.Description).HasColumnName("description").IsRequired();
            e.Property(x => x.Status).HasColumnName("status").HasMaxLength(16).IsRequired();
            e.Property(x => x.OpenedAt).HasColumnName("opened_at");
            e.Property(x => x.DecideBy).HasColumnName("decide_by");
            e.Property(x => x.Extended).HasColumnName("extended");
            e.Property(x => x.ExtendedBy).HasColumnName("extended_by");
            e.Property(x => x.ExtendedAt).HasColumnName("extended_at");
            e.Property(x => x.ExtensionReason).HasColumnName("extension_reason");
            e.Property(x => x.OverdueAlertedAt).HasColumnName("overdue_alerted_at");
            e.Property(x => x.ExpertStatement).HasColumnName("expert_statement");
            e.Property(x => x.ExpertStatementAt).HasColumnName("expert_statement_at");
            e.Property(x => x.StatementDueBy).HasColumnName("statement_due_by");
            e.Property(x => x.StatementReminderSentAt).HasColumnName("statement_reminder_sent_at");
            e.Property(x => x.AssignedStaffId).HasColumnName("assigned_staff_id");
            e.Property(x => x.FileAccessRevision).HasColumnName("file_access_revision");
            e.Property(x => x.ResolvedBy).HasColumnName("resolved_by");
            e.Property(x => x.RefundPct).HasColumnName("refund_pct");
            e.Property(x => x.ResolutionNote).HasColumnName("resolution_note");
            e.Property(x => x.ClosedAt).HasColumnName("closed_at");

            // One dispute per case; the admin queue reads open disputes by deadline
            e.HasIndex(x => x.ReviewCaseId).IsUnique().HasDatabaseName("ux_review_dispute_case");
            e.HasIndex(x => new { x.Status, x.DecideBy })
                .HasDatabaseName("ix_review_dispute_queue");

            e.HasOne<ReviewCase>()
                .WithMany()
                .HasForeignKey(x => x.ReviewCaseId)
                .HasConstraintName("fk_review_dispute_case");
        });

        // OutcomeReview
        modelBuilder.Entity<OutcomeReview>(e =>
        {
            e.ToTable("outcome_review", "review");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.ReviewCaseId).HasColumnName("review_case_id");
            e.Property(x => x.RequestedBy).HasColumnName("requested_by");
            e.Property(x => x.Reason).HasColumnName("reason").IsRequired();
            e.Property(x => x.Status).HasColumnName("status").HasMaxLength(16).IsRequired();
            e.Property(x => x.RequestedAt).HasColumnName("requested_at");
            e.Property(x => x.DecideBy).HasColumnName("decide_by");
            e.Property(x => x.DecidedBy).HasColumnName("decided_by");
            e.Property(x => x.DecidedAt).HasColumnName("decided_at");
            e.Property(x => x.DecisionNote).HasColumnName("decision_note");

            // One review per case: the decision is final
            e.HasIndex(x => x.ReviewCaseId).IsUnique().HasDatabaseName("ux_outcome_review_case");
            e.HasOne<ReviewCase>()
                .WithMany()
                .HasForeignKey(x => x.ReviewCaseId)
                .HasConstraintName("fk_outcome_review_case");
        });

        // CompensationClaim
        modelBuilder.Entity<CompensationClaim>(e =>
        {
            e.ToTable(
                "compensation_claim",
                "review",
                t =>
                    t.HasCheckConstraint(
                        "ck_compensation_claim_amounts",
                        "fine_amount >= 0 AND late_interest_amount >= 0 AND fixing_cost_amount >= 0"
                            + " AND fine_amount + late_interest_amount + fixing_cost_amount > 0"
                    )
            );
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.ReviewCaseId).HasColumnName("review_case_id");
            e.Property(x => x.Status).HasColumnName("status").HasMaxLength(16).IsRequired();
            e.Property(x => x.Description).HasColumnName("description").IsRequired();
            e.Property(x => x.FineAmount).HasColumnName("fine_amount");
            e.Property(x => x.LateInterestAmount).HasColumnName("late_interest_amount");
            e.Property(x => x.FixingCostAmount).HasColumnName("fixing_cost_amount");
            e.Property(x => x.DocumentId).HasColumnName("document_id");
            e.Property(x => x.DocumentName)
                .HasColumnName("document_name")
                .HasMaxLength(ReviewAttachment.MaxFileNameLength)
                .IsRequired();
            e.Property(x => x.SubmittedAt).HasColumnName("submitted_at");
            e.Property(x => x.CheckedBy).HasColumnName("checked_by");
            e.Property(x => x.CheckedAt).HasColumnName("checked_at");
            e.Property(x => x.CheckNote).HasColumnName("check_note");
            e.Property(x => x.ReplyDueBy).HasColumnName("reply_due_by");
            e.Property(x => x.ExpertReply).HasColumnName("expert_reply");
            e.Property(x => x.ExpertReplyAt).HasColumnName("expert_reply_at");
            e.Property(x => x.SecondOpinion).HasColumnName("second_opinion");
            e.Property(x => x.SecondOpinionAt).HasColumnName("second_opinion_at");
            e.Property(x => x.NegotiateBy).HasColumnName("negotiate_by");
            e.Property(x => x.Agreed).HasColumnName("agreed");
            e.Property(x => x.OutcomeNote).HasColumnName("outcome_note");
            e.Property(x => x.ClosedBy).HasColumnName("closed_by");
            e.Property(x => x.ClosedAt).HasColumnName("closed_at");

            // One claim per case; a refused one may be sent again with better papers
            e.HasIndex(x => x.ReviewCaseId)
                .IsUnique()
                .HasFilter("status <> 'REJECTED'")
                .HasDatabaseName("ux_compensation_claim_case");

            e.HasOne<ReviewCase>()
                .WithMany()
                .HasForeignKey(x => x.ReviewCaseId)
                .HasConstraintName("fk_compensation_claim_case");
            e.HasOne<ReviewAttachment>()
                .WithMany()
                .HasForeignKey(x => x.DocumentId)
                .HasConstraintName("fk_compensation_claim_document");
        });

        // ChatAnswerReport: no foreign key to chat_message, the report outlives a deleted conversation
        modelBuilder.Entity<ChatAnswerReport>(e =>
        {
            e.ToTable("chat_answer_report", "workspace");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.MessageId).HasColumnName("message_id");
            e.Property(x => x.ConversationId).HasColumnName("conversation_id");
            e.Property(x => x.ReporterUserId).HasColumnName("reporter_user_id");
            e.Property(x => x.Reason).HasColumnName("reason").HasMaxLength(32).IsRequired();
            e.Property(x => x.ReasonNote)
                .HasColumnName("reason_note")
                .HasMaxLength(ChatAnswerReport.MaxNoteLength);
            e.Property(x => x.CitationIndex).HasColumnName("citation_index");
            e.Property(x => x.QuotedText)
                .HasColumnName("quoted_text")
                .HasMaxLength(ChatAnswerReport.MaxQuotedTextLength);
            e.Property(x => x.SuggestedSource)
                .HasColumnName("suggested_source")
                .HasMaxLength(ChatAnswerReport.MaxSuggestedSourceLength);
            e.Property(x => x.Snapshot)
                .HasColumnName("snapshot")
                .HasColumnType("jsonb")
                .IsRequired();
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
            e.Property(x => x.Status).HasColumnName("status").HasMaxLength(16).IsRequired();
            e.Property(x => x.ResolvedBy).HasColumnName("resolved_by");
            e.Property(x => x.ResolvedAt).HasColumnName("resolved_at");
            e.Property(x => x.AdminReply)
                .HasColumnName("admin_reply")
                .HasMaxLength(ChatAnswerReport.MaxReplyLength);
            e.Ignore(x => x.IsOpen);

            e.HasIndex(x => new { x.MessageId, x.ReporterUserId })
                .IsUnique()
                .HasDatabaseName("ux_chat_answer_report_message_reporter");
            e.HasIndex(x => new { x.Status, x.CreatedAt })
                .HasDatabaseName("ix_chat_answer_report_status");
        });

        modelBuilder.Entity<DisputeFileAccess>(e =>
        {
            e.ToTable("dispute_file_access", "review");
            e.HasKey(x => new { x.DisputeId, x.FileId });
            e.Property(x => x.PreviewKind).HasMaxLength(16);
            e.Property(x => x.ReasonCode).HasMaxLength(32);
            e.HasOne<ReviewDispute>().WithMany().HasForeignKey(x => x.DisputeId);
        });
        modelBuilder.Entity<DisputeFileEvent>(e =>
        {
            e.ToTable("dispute_file_event", "review");
            e.HasKey(x => x.Id);
            e.Property(x => x.Action).HasMaxLength(32);
            e.Property(x => x.ReasonCode).HasMaxLength(32);
            e.HasIndex(x => new { x.DisputeId, x.At });
        });

        // ExpertReport: at most one per case from the client and one from the system (empty reporter)
        modelBuilder.Entity<ExpertReport>(e =>
        {
            e.ToTable("expert_report", "review");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.ReviewCaseId).HasColumnName("review_case_id");
            e.Property(x => x.ExpertUserId).HasColumnName("expert_user_id");
            e.Property(x => x.ReporterUserId).HasColumnName("reporter_user_id");
            e.Property(x => x.Reason)
                .HasColumnName("reason")
                .HasMaxLength(ExpertReport.MaxReasonLength)
                .IsRequired();
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
            e.Property(x => x.ClosedBy).HasColumnName("closed_by");
            e.Property(x => x.ClosedAt).HasColumnName("closed_at");
            e.Property(x => x.Outcome)
                .HasColumnName("outcome")
                .HasMaxLength(ExpertReport.MaxReasonLength);
            e.Ignore(x => x.IsOpen);

            e.HasIndex(x => new { x.ReviewCaseId, x.ReporterUserId })
                .IsUnique()
                .HasDatabaseName("ux_expert_report_case_reporter");
            e.HasOne<ReviewCase>()
                .WithMany()
                .HasForeignKey(x => x.ReviewCaseId)
                .HasConstraintName("fk_expert_report_case");
        });

        // ReviewAttachment
        modelBuilder.Entity<ReviewAttachment>(e =>
        {
            e.ToTable("review_attachment", "review");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.ReviewCaseId).HasColumnName("review_case_id");
            e.Property(x => x.InfoRequestId).HasColumnName("info_request_id");
            e.Property(x => x.FileUrl).HasColumnName("file_url").IsRequired();
            e.Property(x => x.FileName).HasColumnName("file_name").IsRequired();
            e.Property(x => x.ContentType)
                .HasColumnName("content_type")
                .HasMaxLength(128)
                .IsRequired();
            e.Property(x => x.SizeBytes).HasColumnName("size_bytes");
            e.Property(x => x.ContentHash).HasColumnName("content_hash").HasMaxLength(64);
            e.Property(x => x.UploadedBy).HasColumnName("uploaded_by");
            e.Property(x => x.UploadedAt)
                .HasColumnName("uploaded_at")
                .HasDefaultValueSql("now()")
                .IsRequired();

            e.HasIndex(x => x.ReviewCaseId).HasDatabaseName("ix_review_attachment_2");

            e.HasOne(x => x.ReviewCase)
                .WithMany(c => c.Attachments)
                .HasForeignKey(x => x.ReviewCaseId)
                .HasConstraintName("fk_review_attachment_51");

            // Composite FK: (review_case_id, info_request_id) -> info_request (review_case_id, id)
            e.HasOne(x => x.InfoRequest)
                .WithMany(i => i.Attachments)
                .HasPrincipalKey(i => new { i.ReviewCaseId, i.Id })
                .HasForeignKey(x => new { x.ReviewCaseId, x.InfoRequestId })
                .HasConstraintName("fk_review_attachment_53");
        });

        // ReviewStatusHistory
        modelBuilder.Entity<ReviewStatusHistory>(e =>
        {
            e.ToTable("review_status_history", "review");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.ReviewCaseId).HasColumnName("review_case_id");
            e.Property(x => x.FromStatus).HasColumnName("from_status");
            e.Property(x => x.ToStatus).HasColumnName("to_status").IsRequired();
            e.Property(x => x.ActorUserId).HasColumnName("actor_user_id");
            e.Property(x => x.Note).HasColumnName("note");
            e.Property(x => x.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()")
                .IsRequired();

            e.HasIndex(x => new { x.ReviewCaseId, x.CreatedAt })
                .HasDatabaseName("ix_review_status_history_2");

            e.HasOne(x => x.ReviewCase)
                .WithMany(c => c.StatusHistories)
                .HasForeignKey(x => x.ReviewCaseId)
                .HasConstraintName("fk_review_status_history_54");
        });

        // CaseMessage
        modelBuilder.Entity<CaseMessage>(e =>
        {
            e.ToTable("case_message", "review");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.ReviewCaseId).HasColumnName("review_case_id");
            e.Property(x => x.SenderUserId).HasColumnName("sender_user_id");
            e.Property(x => x.SenderRole)
                .HasColumnName("sender_role")
                .HasMaxLength(16)
                .IsRequired();
            e.Property(x => x.Content)
                .HasColumnName("content")
                .HasMaxLength(CaseMessage.MaxLength)
                .IsRequired();
            e.Property(x => x.CreatedAt).HasColumnName("created_at").IsRequired();

            e.HasIndex(x => new { x.ReviewCaseId, x.CreatedAt })
                .HasDatabaseName("ix_case_message_2");

            e.HasOne<ReviewCase>()
                .WithMany()
                .HasForeignKey(x => x.ReviewCaseId)
                .OnDelete(DeleteBehavior.Cascade)
                .HasConstraintName("fk_case_message_55");
        });

        // CaseFileOpen
        modelBuilder.Entity<CaseFileOpen>(e =>
        {
            e.ToTable("case_file_open", "review");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.ReviewCaseId).HasColumnName("review_case_id");
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.FileName).HasColumnName("file_name").IsRequired();
            e.Property(x => x.OpenedAt).HasColumnName("opened_at");
            e.HasIndex(x => new { x.ReviewCaseId, x.OpenedAt })
                .HasDatabaseName("ix_case_file_open_case");
            e.HasOne<ReviewCase>()
                .WithMany()
                .HasForeignKey(x => x.ReviewCaseId)
                .HasConstraintName("fk_case_file_open_case");
        });

        // CaseReadMarker
        modelBuilder.Entity<CaseReadMarker>(e =>
        {
            e.ToTable("case_read_marker", "review");
            e.HasKey(x => new { x.ReviewCaseId, x.UserId });
            e.Property(x => x.ReviewCaseId).HasColumnName("review_case_id");
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.LastReadMessageId).HasColumnName("last_read_message_id");
            e.Property(x => x.LastReadAt).HasColumnName("last_read_at").IsRequired();
            e.Property(x => x.UpdatedAt).HasColumnName("updated_at").IsRequired();

            e.HasOne<ReviewCase>()
                .WithMany()
                .HasForeignKey(x => x.ReviewCaseId)
                .OnDelete(DeleteBehavior.Cascade)
                .HasConstraintName("fk_case_read_marker_56");
        });

        modelBuilder.Entity<EventOutboxEntry>(e =>
        {
            e.ToTable("event_outbox", "review");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.MessageType)
                .HasColumnName("message_type")
                .HasMaxLength(200)
                .IsRequired();
            e.Property(x => x.Payload).HasColumnName("payload").IsRequired();
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
            e.Property(x => x.SentAt).HasColumnName("sent_at");
            // The publisher reads only unsent rows, oldest first
            e.HasIndex(x => x.CreatedAt)
                .HasFilter("sent_at IS NULL")
                .HasDatabaseName("ix_event_outbox_unsent");
        });
    }

    /// <summary>Brings documents in step with the review case moves in this save, in the same transaction.</summary>
    public override async Task<int> SaveChangesAsync(
        bool acceptAllChangesOnSuccess,
        CancellationToken cancellationToken = default
    )
    {
        await CaseDocuments.SyncAsync(this, cancellationToken);
        return await base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
    }
}
