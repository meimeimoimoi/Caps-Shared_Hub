using Caps.Billing.Domain;
using Caps.Billing.Infrastructure.Messaging;
using Microsoft.EntityFrameworkCore;

namespace Caps.Billing.Infrastructure.Persistence;

/// <summary>The billing service's database (schema billing): payments, credits, escrow and payouts.</summary>
public sealed class BillingDbContext(DbContextOptions<BillingDbContext> options)
    : DbContext(options)
{
    public DbSet<PaymentTransaction> PaymentTransactions => Set<PaymentTransaction>();
    public DbSet<CreditWallet> CreditWallets => Set<CreditWallet>();
    public DbSet<CreditLedger> CreditLedgers => Set<CreditLedger>();
    public DbSet<Escrow> Escrows => Set<Escrow>();
    public DbSet<Settlement> Settlements => Set<Settlement>();
    public DbSet<BankAccount> BankAccounts => Set<BankAccount>();
    public DbSet<PayoutTransaction> PayoutTransactions => Set<PayoutTransaction>();
    public DbSet<SuspendedAccount> SuspendedAccounts => Set<SuspendedAccount>();
    public DbSet<Dispute> Disputes => Set<Dispute>();
    public DbSet<NotificationOutboxEntry> NotificationOutbox => Set<NotificationOutboxEntry>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasDefaultSchema("billing");

        // User and review case ids are plain columns: those rows live in other services,
        // so there are no cross-service foreign keys and each service migrates on its own.

        // CreditWallet
        modelBuilder.Entity<CreditWallet>(e =>
        {
            // The database refuses impossible money even if a bug reaches it (2026-12-30)
            e.ToTable(
                "credit_wallet",
                t =>
                {
                    t.HasCheckConstraint("ck_credit_wallet_balance", "balance >= 0");
                    t.HasCheckConstraint("ck_credit_wallet_held", "held >= 0");
                }
            );
            e.HasKey(x => x.UserId);
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.Balance).HasColumnName("balance").HasDefaultValue(0L);
            e.Property(x => x.Held).HasColumnName("held").HasDefaultValue(0L);
            e.Property(x => x.UpdatedAt)
                .HasColumnName("updated_at")
                .HasDefaultValueSql("now()")
                .IsRequired();
        });

        // PaymentTransaction
        modelBuilder.Entity<PaymentTransaction>(e =>
        {
            e.ToTable(
                "payment_transaction",
                t => t.HasCheckConstraint("ck_payment_transaction_amount", "amount > 0")
            );
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.ReviewCaseId).HasColumnName("review_case_id");
            e.Property(x => x.Purpose).HasColumnName("purpose").IsRequired();
            e.Property(x => x.Amount).HasColumnName("amount");
            e.Property(x => x.Provider)
                .HasColumnName("provider")
                .HasDefaultValue("PAYOS")
                .IsRequired();
            e.Property(x => x.OrderCode).HasColumnName("order_code").IsRequired();
            e.HasIndex(x => x.OrderCode).IsUnique();
            e.Property(x => x.Status)
                .HasColumnName("status")
                .HasDefaultValue("PENDING")
                .IsRequired();
            e.Property(x => x.PaidAt).HasColumnName("paid_at");
            e.Property(x => x.CheckoutUrl).HasColumnName("checkout_url");
            e.Property(x => x.CheckoutExpiresAt).HasColumnName("checkout_expires_at");
            e.Property(x => x.PayerEmail).HasColumnName("payer_email").HasMaxLength(256);
            e.Property(x => x.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()")
                .IsRequired();

            e.HasIndex(x => new { x.UserId, x.Status }).HasDatabaseName("ix_payment_transaction_2");
            e.HasIndex(x => x.ReviewCaseId);
        });

        // CreditLedger
        modelBuilder.Entity<CreditLedger>(e =>
        {
            e.ToTable("credit_ledger");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.EntryType).HasColumnName("entry_type").IsRequired();
            e.Property(x => x.Amount).HasColumnName("amount");
            e.Property(x => x.BalanceAfter).HasColumnName("balance_after");
            e.Property(x => x.IdempotencyKey).HasColumnName("idempotency_key").IsRequired();
            e.HasIndex(x => x.IdempotencyKey).IsUnique();
            e.Property(x => x.RefPaymentId).HasColumnName("ref_payment_id");
            e.Property(x => x.RefAiUsageId).HasColumnName("ref_ai_usage_id");
            e.Property(x => x.RefDocumentVersionId).HasColumnName("ref_document_version_id");
            e.Property(x => x.Note).HasColumnName("note");
            e.Property(x => x.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()")
                .IsRequired();

            e.HasIndex(x => new { x.UserId, x.CreatedAt }).HasDatabaseName("ix_credit_ledger_2");

            e.HasOne(x => x.PaymentTransaction)
                .WithMany()
                .HasForeignKey(x => x.RefPaymentId)
                .HasConstraintName("fk_credit_ledger_70");
        });

        // Escrow
        modelBuilder.Entity<Escrow>(e =>
        {
            e.ToTable("escrow", t => t.HasCheckConstraint("ck_escrow_amount", "amount > 0"));
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.HasIndex(x => x.UserId);
            e.Property(x => x.ReviewCaseId).HasColumnName("review_case_id");
            e.HasIndex(x => x.ReviewCaseId).IsUnique();
            e.Property(x => x.Amount).HasColumnName("amount");
            e.Property(x => x.Status).HasColumnName("status").HasDefaultValue("HELD").IsRequired();
            e.Property(x => x.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()")
                .IsRequired();
            e.Property(x => x.UpdatedAt)
                .HasColumnName("updated_at")
                .HasDefaultValueSql("now()")
                .IsRequired();
        });

        // Settlement
        modelBuilder.Entity<Settlement>(e =>
        {
            // ponytail: the parts adding up to the escrow spans two tables, so the code keeps it (Settlement.For*);
            // a trigger could if a bug ever splits wrong
            e.ToTable(
                "settlement",
                t =>
                    t.HasCheckConstraint(
                        "ck_settlement_parts",
                        "user_refund_amount >= 0 AND expert_payout_amount >= 0 AND platform_fee_amount >= 0"
                    )
            );
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.ReviewCaseId).HasColumnName("review_case_id");
            e.HasIndex(x => x.ReviewCaseId).IsUnique();
            e.Property(x => x.Reason).HasColumnName("reason").IsRequired();
            e.Property(x => x.UserRefundAmount)
                .HasColumnName("user_refund_amount")
                .HasDefaultValue(0L);
            e.Property(x => x.ExpertPayoutAmount)
                .HasColumnName("expert_payout_amount")
                .HasDefaultValue(0L);
            e.Property(x => x.PlatformFeeAmount)
                .HasColumnName("platform_fee_amount")
                .HasDefaultValue(0L);
            e.Property(x => x.SettledAt)
                .HasColumnName("settled_at")
                .HasDefaultValueSql("now()")
                .IsRequired();
            e.Property(x => x.ServiceCode).HasColumnName("service_code").HasMaxLength(64);
            e.Property(x => x.Outcome).HasColumnName("outcome").HasMaxLength(40);
            // The revenue page reads a date range newest first, a page at a time (keyset on settled_at, id)
            e.HasIndex(x => new { x.SettledAt, x.Id });
        });

        // BankAccount
        modelBuilder.Entity<BankAccount>(e =>
        {
            e.ToTable("bank_account");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.OwnerEmail).HasColumnName("owner_email");
            e.Property(x => x.OwnerKind).HasColumnName("owner_kind").HasMaxLength(16).IsRequired();
            e.Property(x => x.BankBin).HasColumnName("bank_bin").IsRequired();
            e.Property(x => x.BankName).HasColumnName("bank_name").IsRequired();
            e.Property(x => x.AccountNumberEnc).HasColumnName("account_number_enc").IsRequired();
            e.Property(x => x.AccountNumberHash).HasColumnName("account_number_hash").IsRequired();
            e.Property(x => x.AccountLast4).HasColumnName("account_last4").IsRequired();
            e.Property(x => x.AccountHolderName).HasColumnName("account_holder_name").IsRequired();
            e.HasIndex(x => x.UserId);
            // At most one default and no duplicate number per bank among a user's linked (not deleted) accounts
            e.HasIndex(x => x.UserId, "ux_bank_account_default")
                .IsUnique()
                .HasFilter("is_default AND deleted_at IS NULL");
            e.HasIndex(
                    x => new
                    {
                        x.UserId,
                        x.BankBin,
                        x.AccountNumberHash,
                    },
                    "ux_bank_account_number"
                )
                .IsUnique()
                .HasFilter("deleted_at IS NULL");
            e.Property(x => x.IsDefault).HasColumnName("is_default").HasDefaultValue(false);
            e.Property(x => x.Status)
                .HasColumnName("status")
                .HasDefaultValue("UNVERIFIED")
                .IsRequired();
            e.Property(x => x.RejectionReason).HasColumnName("rejection_reason");
            e.Property(x => x.VerifiedBy).HasColumnName("verified_by");
            e.Property(x => x.VerifiedAt).HasColumnName("verified_at");
            e.Property(x => x.DeletedAt).HasColumnName("deleted_at");
            e.Property(x => x.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()")
                .IsRequired();
            e.Property(x => x.UpdatedAt)
                .HasColumnName("updated_at")
                .HasDefaultValueSql("now()")
                .IsRequired();
        });

        // SuspendedAccount
        modelBuilder.Entity<SuspendedAccount>(e =>
        {
            e.ToTable("suspended_account");
            e.HasKey(x => x.UserId);
            e.Property(x => x.UserId).HasColumnName("user_id").ValueGeneratedNever();
            e.Property(x => x.Reason).HasColumnName("reason");
            e.Property(x => x.SuspendedBy).HasColumnName("suspended_by");
            e.Property(x => x.SuspendedAt).HasColumnName("suspended_at");
            e.Property(x => x.LiftedAt).HasColumnName("lifted_at");
            e.Ignore(x => x.HoldReason);
        });

        // PayoutTransaction
        modelBuilder.Entity<PayoutTransaction>(e =>
        {
            e.ToTable(
                "payout_transaction",
                t => t.HasCheckConstraint("ck_payout_transaction_amount", "amount > 0")
            );
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.SettlementId).HasColumnName("settlement_id");
            e.Property(x => x.PayoutType).HasColumnName("payout_type").IsRequired();
            // One order to send per party; a part already sent, or a cancelled one, stays beside it
            e.HasIndex(x => new { x.SettlementId, x.PayoutType })
                .IsUnique()
                .HasFilter("status IN ('PENDING', 'PROCESSING', 'FAILED')");
            e.Property(x => x.PaymentId).HasColumnName("payment_id");
            // Not unique: more money may arrive on a link after the first part went back
            e.HasIndex(x => x.PaymentId);
            e.Property(x => x.RecipientUserId).HasColumnName("recipient_user_id");
            e.Property(x => x.RecipientEmail).HasColumnName("recipient_email");
            e.HasIndex(x => x.RecipientUserId);
            e.Property(x => x.Amount).HasColumnName("amount");
            e.Property(x => x.BankAccountId).HasColumnName("bank_account_id");
            e.Property(x => x.SnapBankBin).HasColumnName("snap_bank_bin");
            e.Property(x => x.SnapBankName).HasColumnName("snap_bank_name");
            e.Property(x => x.SnapAccountLast4).HasColumnName("snap_account_last4");
            e.Property(x => x.SnapHolderName).HasColumnName("snap_holder_name");
            e.Property(x => x.Provider)
                .HasColumnName("provider")
                .HasDefaultValue("PAYOS")
                .IsRequired();
            e.Property(x => x.ProviderRef).HasColumnName("provider_ref");
            e.HasIndex(x => x.ProviderRef).IsUnique();
            e.Property(x => x.Status)
                .HasColumnName("status")
                .HasDefaultValue("PENDING")
                .IsRequired();
            e.Property(x => x.AttemptCount).HasColumnName("attempt_count").HasDefaultValue(0);
            e.Property(x => x.LastError).HasColumnName("last_error");
            e.Property(x => x.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()")
                .IsRequired();
            e.Property(x => x.UpdatedAt)
                .HasColumnName("updated_at")
                .HasDefaultValueSql("now()")
                .IsRequired();
            e.Property(x => x.CompletedAt).HasColumnName("completed_at");
            e.Property(x => x.HoldReason).HasColumnName("hold_reason").HasMaxLength(1000);
            e.Property(x => x.HeldBy).HasColumnName("held_by");
            e.Property(x => x.HeldAt).HasColumnName("held_at");
            e.Property(x => x.HoldReviewBy).HasColumnName("hold_review_by");
            e.Property(x => x.ReleasedAt).HasColumnName("released_at");
            e.Property(x => x.SendFrom).HasColumnName("send_from");
            e.Property(x => x.HeldDays).HasColumnName("held_days").HasDefaultValue(0);
            e.Property(x => x.TransferFee).HasColumnName("transfer_fee");

            e.HasIndex(x => new { x.Status, x.CreatedAt })
                .HasDatabaseName("ix_payout_transaction_4");

            e.HasOne(x => x.Settlement)
                .WithMany(s => s.PayoutTransactions)
                .HasForeignKey(x => x.SettlementId)
                .OnDelete(DeleteBehavior.Cascade)
                .HasConstraintName("fk_payout_transaction_60");

            e.HasOne(x => x.Payment)
                .WithMany()
                .HasForeignKey(x => x.PaymentId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("fk_payout_transaction_payment");

            e.HasOne(x => x.BankAccount)
                .WithMany()
                .HasForeignKey(x => x.BankAccountId)
                .HasConstraintName("fk_payout_transaction_61");

            e.HasMany(x => x.History)
                .WithOne()
                .HasForeignKey(x => x.PayoutId)
                .HasConstraintName("fk_payout_status_history_payout");
        });

        // NotificationOutbox: payout notices waiting to be published to RabbitMQ
        modelBuilder.Entity<NotificationOutboxEntry>(e =>
        {
            e.ToTable("notification_outbox");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.MessageType)
                .HasColumnName("message_type")
                .HasMaxLength(128)
                .IsRequired();
            e.Property(x => x.Payload).HasColumnName("payload").IsRequired();
            e.Property(x => x.CreatedAt).HasColumnName("created_at").IsRequired();
            e.Property(x => x.SentAt).HasColumnName("sent_at");
            // The publisher scans unsent rows in creation order
            e.HasIndex(x => new { x.SentAt, x.CreatedAt })
                .HasDatabaseName("ix_notification_outbox_pending");
        });

        // PayoutStatusHistory: append-only audit of every payout status change
        modelBuilder.Entity<PayoutStatusHistory>(e =>
        {
            e.ToTable("payout_status_history");
            e.HasKey(x => x.Id);
            // The domain sets the id: a row added to a loaded payout's history must be inserted, not updated
            e.Property(x => x.Id).HasColumnName("id").ValueGeneratedNever();
            e.Property(x => x.PayoutId).HasColumnName("payout_id");
            e.HasIndex(x => x.PayoutId);
            e.Property(x => x.Status).HasColumnName("status").IsRequired();
            e.Property(x => x.AttemptNo).HasColumnName("attempt_no");
            e.Property(x => x.AccountLast4).HasColumnName("account_last4");
            e.Property(x => x.ActorUserId).HasColumnName("actor_user_id");
            e.Property(x => x.Note).HasColumnName("note");
            e.Property(x => x.At).HasColumnName("at").IsRequired();
        });

        // Dispute
        modelBuilder.Entity<Dispute>(e =>
        {
            e.ToTable("dispute");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.ReviewCaseId).HasColumnName("review_case_id");
            e.HasIndex(x => x.ReviewCaseId).IsUnique();
            e.Property(x => x.RaisedBy).HasColumnName("raised_by");
            e.Property(x => x.Grounds).HasColumnName("grounds").IsRequired();
            e.Property(x => x.Evidence).HasColumnName("evidence").HasColumnType("jsonb");
            e.Property(x => x.ArbiterUserId).HasColumnName("arbiter_user_id");
            e.HasIndex(x => x.ArbiterUserId);
            e.Property(x => x.SlaDueAt).HasColumnName("sla_due_at").IsRequired();
            e.Property(x => x.Outcome).HasColumnName("outcome");
            e.Property(x => x.ResolutionNote).HasColumnName("resolution_note");
            e.Property(x => x.Status).HasColumnName("status").HasDefaultValue("OPEN").IsRequired();
            e.Property(x => x.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()")
                .IsRequired();
            e.Property(x => x.ResolvedAt).HasColumnName("resolved_at");
        });
    }
}
