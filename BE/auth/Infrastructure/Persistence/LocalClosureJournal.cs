using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Common.Application;
using Caps.Common.Domain;
using Microsoft.EntityFrameworkCore;

namespace Caps.Auth.Infrastructure.Persistence;

/// <summary>Only bound to a disposable loopback database and explicitly configured synthetic participant.</summary>
public sealed class LocalClosureJournal(
    AuthDbContext db,
    Guid participant,
    WorkCalendar? calendar = null,
    bool external = false,
    Guid[]? operators = null,
    Guid[]? reviewers = null,
    TimeProvider? clock = null
) : ILocalClosureJournal
{
    public static async Task InitializeAsync(AuthDbContext db, CancellationToken ct)
    {
        await db.Database.ExecuteSqlRawAsync(
            """
            CREATE TABLE IF NOT EXISTS identity.closure_local (
                ticket uuid PRIMARY KEY, subject uuid UNIQUE NOT NULL, digest bytea UNIQUE NOT NULL,
                received timestamptz NOT NULL,pending text[] NOT NULL);
            ALTER TABLE identity.closure_local ADD COLUMN IF NOT EXISTS acknowledge_by timestamptz;
            ALTER TABLE identity.closure_local ADD COLUMN IF NOT EXISTS complete_by timestamptz;
            ALTER TABLE identity.closure_local ADD COLUMN IF NOT EXISTS extra_days int NOT NULL DEFAULT 0;
            ALTER TABLE identity.closure_local ADD COLUMN IF NOT EXISTS extension_reason text;
            CREATE TABLE IF NOT EXISTS identity.closure_review_local(
                id uuid PRIMARY KEY,ticket uuid NOT NULL REFERENCES identity.closure_local(ticket),
                service text NOT NULL, evidence uuid UNIQUE NOT NULL,reason text NOT NULL,days int NOT NULL,
                author uuid NOT NULL,created_at timestamptz NOT NULL,reviewer uuid,approved boolean,reviewed_at timestamptz);
            CREATE UNIQUE INDEX IF NOT EXISTS closure_pending_decision_local ON identity.closure_review_local(ticket,service) WHERE approved IS NULL;
            CREATE TABLE IF NOT EXISTS identity.closure_receipt_local(
                ticket uuid NOT NULL REFERENCES identity.closure_local(ticket),service text NOT NULL,
                state text NOT NULL,reason text NOT NULL,checked_at timestamptz NOT NULL,recheck timestamptz,
                PRIMARY KEY(ticket,service));
            CREATE TABLE IF NOT EXISTS identity.closure_proof_local(
                evidence uuid PRIMARY KEY,ticket uuid NOT NULL REFERENCES identity.closure_local(ticket),
                service text NOT NULL CHECK(service IN ('Storage','Recovery')),
                checked_at timestamptz NOT NULL, revoked_at timestamptz)
            """,
            ct
        );
    }

    public bool Allowed(Guid subject) => subject != Guid.Empty && subject == participant;

    public async Task<ClosureProgress> StartAsync(
        Guid subject,
        byte[] digest,
        DateTimeOffset now,
        CancellationToken ct
    )
    {
        var ticket = Guid.NewGuid();
        var ack = (calendar ?? WorkCalendar.WeekendsOnly).AddWorkingDays(now, 2);
        var deadline = now.AddDays(external ? 30 : 20);
        await db.VerificationTokens.Where(t => t.UserId == subject).ExecuteDeleteAsync(ct);
        await db.UserAvatars.Where(a => a.UserId == subject).ExecuteDeleteAsync(ct);
        await db.BusinessProfiles.Where(p => p.UserId == subject).ExecuteDeleteAsync(ct);
        await db.StaffCredentials.Where(c => c.UserId == subject).ExecuteDeleteAsync(ct);
        await db.StaffRecoveries.Where(c => c.UserId == subject).ExecuteDeleteAsync(ct);
        string[] pending = ["Expert", "Workflow", "Billing", "Notification", "Storage", "Recovery"];
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"""
            INSERT INTO identity.closure_local(ticket,subject,digest,received,pending,acknowledge_by,complete_by)
            VALUES ({ticket},{subject},{digest},{now},{pending},{ack},{deadline});
                INSERT INTO identity.closure_receipt_local(ticket,service,state,reason,checked_at)
                VALUES ({ticket},'AuthProfile','Confirmed','ProfileClearedAccountRestricted',{now})
            """,
            ct
        );
        new Messaging.AuditTrailWriter(db, clock ?? TimeProvider.System).Record(
            "ACCOUNT_CLOSURE",
            ticket,
            "CLOSURE_REQUESTED",
            subject,
            new { result = "RECEIVED" }
        );
        return await FindAsync(digest, ct) ?? throw new InvalidOperationException();
    }

    private sealed record TicketRow(
        Guid Ticket,
        DateTimeOffset Received,
        string[] Pending,
        DateTimeOffset? Ack,
        DateTimeOffset? Complete,
        int Days,
        string? Reason
    );

    public async Task<ClosureProgress?> FindAsync(byte[] digest, CancellationToken ct)
    {
        var row = await db
            .Database.SqlQuery<TicketRow>(
                $"""
                SELECT ticket AS "Ticket", received AS "Received", pending AS "Pending",
                    acknowledge_by AS "Ack",complete_by AS "Complete",extra_days AS "Days", extension_reason AS "Reason"
                FROM identity.closure_local WHERE digest={digest}
                """
            )
            .SingleOrDefaultAsync(ct);
        if (row == null)
            return null;
        var receipts = await db
            .Database.SqlQuery<ClosureReceipt>(
                $"""
                SELECT service AS "Service",state AS "State",reason AS "Reason",checked_at AS "CheckedAt",recheck AS "Recheck"
                FROM identity.closure_receipt_local WHERE ticket={row.Ticket} ORDER BY service
                """
            )
            .ToArrayAsync(ct);
        return new(row.Ticket, row.Received, row.Pending)
        {
            AcknowledgeBy = row.Ack ?? WorkCalendar.WeekendsOnly.AddWorkingDays(row.Received, 2),
            CompleteBy = row.Complete ?? row.Received.AddDays(20),
            ExtendedDays = row.Days,
            ExtensionReason = row.Reason,
            Receipts = receipts,
        };
    }

    private async Task<ClosureReview[]> ReviewsAsync(Guid ticket, CancellationToken ct) =>
        await db
            .Database.SqlQuery<ClosureReview>(
                $"""
                SELECT id AS "Id",service AS "Service",evidence AS "Evidence",reason AS "Reason",days AS "Days",
                       author AS "Author",created_at AS "CreatedAt"
                FROM identity.closure_review_local WHERE ticket={ticket} AND approved IS NULL ORDER BY created_at
                """
            )
            .ToArrayAsync(ct);

    private void CheckStaff(Guid actor)
    {
        if (
            actor == participant
            || actor == Guid.Empty
            || (operators?.Contains(actor) != true && reviewers?.Contains(actor) != true)
        )
        {
            throw CommonErrors.Forbidden();
        }
    }

    public async Task<ClosureWork?> WorkAsync(Guid actor, CancellationToken ct)
    {
        CheckStaff(actor);
        var digest = await db
            .Database.SqlQuery<byte[]>(
                $"""SELECT digest AS "Value" FROM identity.closure_local WHERE subject={participant}"""
            )
            .SingleOrDefaultAsync(ct);
        if (digest == null)
            return null;
        var progress = await FindAsync(digest, ct) ?? throw CommonErrors.NotFound();
        return new(
            progress,
            await ReviewsAsync(progress.Ticket, ct),
            operators?.Contains(actor) == true,
            reviewers?.Contains(actor) == true,
            actor,
            await ProofsAsync(progress.Ticket, (clock ?? TimeProvider.System).GetUtcNow(), ct)
        );
    }

    // Only the paired probes write evidence. Neither staff endpoint can mint it.
    private async Task<ClosureProof[]> ProofsAsync(
        Guid ticket,
        DateTimeOffset now,
        CancellationToken ct
    ) =>
        await db
            .Database.SqlQuery<ClosureProof>(
                $"""
                SELECT p.evidence AS "Evidence",p.service AS "Service",p.checked_at AS "CheckedAt"
                FROM identity.closure_proof_local p
                JOIN identity.closure_local c ON c.ticket=p.ticket
                WHERE p.ticket={ticket} AND c.subject={participant} AND p.service=ANY(c.pending)
                  AND p.revoked_at IS NULL AND p.checked_at BETWEEN c.received AND {now}
                  AND NOT EXISTS(SELECT 1 FROM identity.closure_review_local a
                      WHERE a.evidence=p.evidence AND a.approved IS NOT NULL)
                  AND NOT EXISTS (
                    SELECT 1 FROM identity.closure_receipt_local r
                    WHERE r.ticket=c.ticket AND (p.service='Recovery' OR r.service IN ('AuthProfile','Workflow','Expert','Notification'))
                      AND (r.state<>'Confirmed' OR r.checked_at>p.checked_at))
                ORDER BY p.checked_at DESC FOR SHARE OF p
                """
            )
            .ToArrayAsync(ct);

    public async Task ReviewAsync(
        Guid actor,
        Guid ticket,
        ClosureReview action,
        bool? approve,
        CancellationToken ct
    )
    {
        CheckStaff(actor);
        var now = (clock ?? TimeProvider.System).GetUtcNow();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var locked = await db
            .Database.SqlQuery<Guid>(
                $"""
                SELECT ticket AS "Value" FROM identity.closure_local WHERE ticket={ticket} AND subject={participant} FOR UPDATE
                """
            )
            .ToArrayAsync(ct);
        if (locked.Length != 1)
            throw CommonErrors.NotFound();
        var work = await WorkAsync(actor, ct) ?? throw CommonErrors.NotFound();
        if (approve != null)
        {
            action =
                work.Reviews.SingleOrDefault(r => r.Id == action.Id)
                ?? throw CommonErrors.NotFound();
            if (!work.CanReview || actor == action.Author)
                throw CommonErrors.Forbidden();
        }
        else if (
            !work.CanPropose
            || action.Evidence == Guid.Empty
            || work.Reviews.Any(r => r.Service == action.Service)
        )
        {
            throw CommonErrors.Forbidden();
        }
        var state = work.Progress;
        var allowed = action.Service switch
        {
            "Extension" => state.Pending.Length > 0
                && state.ExtendedDays == 0
                && now < state.CompleteBy
                && action.Days is >= 1 and <= 20
                && action.Reason is "MultipleSources" or "ComplexReview",
            "Storage" => action.Days == 0
                && action.Reason == "InventoryVerified"
                && state.Pending.Contains("Storage")
                && !state.Pending.Intersect(["Expert", "Workflow", "Notification"]).Any(),
            "Recovery" => action.Days == 0
                && action.Reason == "RestoreVerified"
                && state.Pending.SequenceEqual(["Recovery"]),
            _ => false,
        };
        if (approve != false && !allowed)
            throw CommonErrors.Forbidden();
        if (approve != false && action.Service is "Storage" or "Recovery")
        {
            if (
                !work.Proofs.Any(proof =>
                    proof.Evidence == action.Evidence && proof.Service == action.Service
                )
            )
            {
                throw CommonErrors.Forbidden();
            }
            if (action.Service == "Recovery")
            {
                var previous = await db
                    .Database.SqlQuery<Guid>(
                        $"""
                        SELECT p.evidence AS "Value" FROM identity.closure_proof_local p
                        JOIN identity.closure_review_local r ON r.ticket=p.ticket AND r.evidence=p.evidence
                        WHERE p.ticket={ticket} AND p.service='Storage' AND r.service='Storage'
                            AND r.approved=true AND p.revoked_at IS NULL FOR SHARE OF p
                        """
                    )
                    .ToArrayAsync(ct);
                if (previous.Length != 1)
                    throw CommonErrors.Forbidden();
            }
        }
        if (approve == null)
        {
            var inserted = await db.Database.ExecuteSqlInterpolatedAsync(
                $"""
                INSERT INTO identity.closure_review_local(id,ticket,service,evidence,reason,days,author,created_at)
                VALUES({Guid.NewGuid()},{ticket},{action.Service},{action.Evidence},{action.Reason},{action.Days},{actor},{now})
                ON CONFLICT DO NOTHING
                """,
                ct
            );
            if (inserted != 1)
                throw CommonErrors.Forbidden();
        }
        else
        {
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"""
                UPDATE identity.closure_review_local SET reviewer={actor},approved={approve.Value},reviewed_at={now}
                WHERE id={action.Id}
                """,
                ct
            );
            if (approve == true && action.Service == "Extension")
            {
                await db.Database.ExecuteSqlInterpolatedAsync(
                    $"""
                    UPDATE identity.closure_local SET complete_by={state.CompleteBy.AddDays(
                        action.Days
                    )},
                        extra_days={action.Days},extension_reason={action.Reason} WHERE ticket={ticket}
                    """,
                    ct
                );
            }
            else if (approve == true)
            {
                if (action.Service == "Recovery")
                {
                    string[] required =
                    [
                        "AuthProfile",
                        "Expert",
                        "Workflow",
                        "Notification",
                        "Billing",
                        "Storage",
                    ];
                    if (
                        required.Any(service =>
                            !state.Receipts.Any(r => r.Service == service && r.State == "Confirmed")
                        )
                    )
                    {
                        throw CommonErrors.Forbidden();
                    }
                    var account = await db.Users.SingleAsync(u => u.Id == participant, ct);
                    account.CompleteClosure(Guid.NewGuid(), now);
                    await db.UserRoles.Where(x => x.UserId == participant).ExecuteDeleteAsync(ct);
                    await db
                        .RefreshTokens.Where(x => x.UserId == participant)
                        .ExecuteDeleteAsync(ct);
                    await db.SaveChangesAsync(ct);
                    await db.Database.ExecuteSqlInterpolatedAsync(
                        $"""
                        UPDATE identity.closure_review_local SET approved=false,reviewed_at={now}
                        WHERE ticket={ticket} AND service='Extension' AND approved IS NULL
                        """,
                        ct
                    );
                }
                await db.Database.ExecuteSqlInterpolatedAsync(
                    $"""
                    INSERT INTO identity.closure_receipt_local(ticket,service,state,reason,checked_at)
                    VALUES({ticket},{action.Service},'Confirmed',{action.Reason},{now});
                    UPDATE identity.closure_local SET pending=array_remove(pending,{action.Service}) WHERE ticket={ticket}
                    """,
                    ct
                );
            }
        }
        new Messaging.AuditTrailWriter(db, clock ?? TimeProvider.System).Record(
            "ACCOUNT_CLOSURE",
            ticket,
            approve switch
            {
                null => "CLOSURE_REVIEW_PROPOSED",
                true => "CLOSURE_REVIEW_APPROVED",
                false => "CLOSURE_REVIEW_REJECTED",
            },
            actor,
            new
            {
                actorRole = approve == null ? "SYSTEM_ADMIN" : "AUTHOR_REVIEWER",
                result = "SUCCESS",
            }
        );
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }
}
