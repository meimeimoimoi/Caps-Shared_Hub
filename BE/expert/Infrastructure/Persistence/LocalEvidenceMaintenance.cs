using Caps.Common.Application;
using Caps.Expert.Domain.Applications;
using Caps.Expert.Domain.Qualifications;
using Caps.Expert.Infrastructure.Storage;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Caps.Expert.Infrastructure.Persistence;

/// <summary>Reconciles unreferenced evidence only on the paired, disposable single-host fixture.</summary>
public sealed partial class LocalEvidenceMaintenance(
    ExpertDbContext db,
    S3ObjectStorage storage,
    LocalFixturePolicy policy,
    TimeProvider clock
)
{
    [System.Text.RegularExpressions.GeneratedRegex("^d03-[a-f0-9]{12}$")]
    private static partial System.Text.RegularExpressions.Regex Fixture();

    private sealed record Basis(
        DateTimeOffset? Response,
        DateTimeOffset? Withdrawn,
        DateTimeOffset? Ended,
        bool Held
    );

    public async Task SweepAsync(CancellationToken ct)
    {
        var connection = new NpgsqlConnectionStringBuilder(db.Database.GetConnectionString());
        if (
            connection.Host != "127.0.0.1"
            || connection.Database is not { } database
            || !Fixture().IsMatch(database)
        )
        {
            throw new InvalidOperationException("Requires a disposable fixture database.");
        }
        await db.Database.ExecuteSqlRawAsync(
            """
            CREATE TABLE IF NOT EXISTS expert.evidence_basis_local (
                evidence_id uuid PRIMARY KEY, application_updated timestamptz NOT NULL,
                response_at timestamptz, withdrawn_at timestamptz, ended_at timestamptz,
                held boolean NOT NULL DEFAULT false, CHECK (withdrawn_at IS NULL OR ended_at IS NULL));
            CREATE TABLE IF NOT EXISTS expert.evidence_cleanup_local(
                id uuid PRIMARY KEY, stage text NOT NULL, reviewed_at timestamptz NOT NULL, due_at timestamptz)
            """,
            ct
        );
        var ids = await db.ExpertEvidences.AsNoTracking().Select(e => e.Id).ToListAsync(ct);
        foreach (var id in ids)
        {
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT id FROM expert.expert_evidence WHERE id={id} FOR UPDATE",
                ct
            );
            var row = await db
                .ExpertEvidences.AsNoTracking()
                .Include(e => e.Application)
                    .ThenInclude(a => a.ExpertProfile)
                .SingleOrDefaultAsync(e => e.Id == id, ct);
            if (row == null)
                continue;
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT id FROM expert.expert_application WHERE id={row.ApplicationId} FOR UPDATE",
                ct
            );
            var app = await db
                .ExpertApplications.AsNoTracking()
                .SingleAsync(a => a.Id == row.ApplicationId, ct);
            var shared =
                row.QualificationId != null
                || await db.CompetencyEvidenceLinks.AnyAsync(l => l.EvidenceId == id, ct)
                || await db.Set<CompetencyAssessmentEvidence>()
                    .AnyAsync(l => l.EvidenceId == id, ct)
                || await db.ScreeningPoints.AnyAsync(l => l.EvidenceId == id, ct)
                || (
                    !row.IsLink
                    && await db.ExpertEvidences.AnyAsync(
                        e => e.Id != id && e.FileUrl == row.FileUrl,
                        ct
                    )
                );
            int Limit(string key, int fallback, int min, int max) =>
                policy.Require(key, fallback, min, max, row.CreatedAt);
            var now = clock.GetUtcNow();
            var basis = await db
                .Database.SqlQuery<Basis>(
                    $"""
                    SELECT response_at AS "Response",withdrawn_at AS "Withdrawn",ended_at AS "Ended",
                        (held OR application_updated <> {app.UpdatedAt} OR withdrawn_at < {row.CreatedAt}
                         OR ended_at < {row.CreatedAt}) IS TRUE AS "Held"
                    FROM expert.evidence_basis_local WHERE evidence_id={id} FOR UPDATE
                    """
                )
                .SingleOrDefaultAsync(ct);
            var decision = EvidenceRetention.Evaluate(
                new(
                    row.EvidenceType,
                    app.Status,
                    row.CreatedAt,
                    LastSave: app.UpdatedAt,
                    Submitted: app.SubmittedAt,
                    Decision: app.DecidedAt,
                    ResponseDeadline: basis?.Response,
                    Withdrawn: basis?.Withdrawn,
                    PurposeEnded: basis?.Ended,
                    Held: basis?.Held == true,
                    OtherActiveUse: shared
                ),
                now,
                new(
                    Application: Limit("application", 90, 30, 180),
                    Identity: Limit("identity", 24, 1, 24),
                    Rejected: Limit("rejected", 90, 0, 90),
                    Withdrawn: Limit("withdrawn", 30, 0, 30),
                    Certificate: Limit("certificate", 180, 0, 180),
                    Cv: Limit("cv", 180, 0, 180),
                    Pending: Limit("pending", 7, 1, 14),
                    Backlog: Limit("backlog", 30, 7, 30)
                )
            );
            var stage = decision.PendingWarning ? "ReviewOverdue" : decision.State.ToString();
            var due = decision.ReviewAt;
            async Task Record(string value)
            {
                await db.Database.ExecuteSqlInterpolatedAsync(
                    $"""
                    INSERT INTO expert.evidence_cleanup_local(id,stage,reviewed_at,due_at) VALUES ({id},{value},{now},{due})
                    ON CONFLICT(id) DO UPDATE SET stage=excluded.stage,reviewed_at=excluded.reviewed_at,due_at=excluded.due_at
                    """,
                    ct
                );
            }
            if (
                decision.State != EvidenceRetention.Disposition.ReviewDue
                || row.ExtractionStatus == "PROCESSING"
                || (
                    !row.IsLink
                    && row.FileUrl
                        != $"experts/{row.Application.ExpertProfile.UserId}/{app.Id}/{id}"
                )
            )
            {
                await Record(stage);
            }
            else
            {
                var marked = await db
                    .Database.SqlQuery<Guid>(
                        $"""
                        SELECT id AS "Value" FROM expert.evidence_cleanup_local WHERE id={id} AND stage='Pending' AND due_at={due}
                        """
                    )
                    .AnyAsync(ct);
                if (!marked)
                {
                    await Record("Pending");
                }
                else if (row.IsLink || await storage.EraseFixtureAsync(database, row.FileUrl, ct))
                {
                    await db.ExpertEvidences.Where(e => e.Id == id).ExecuteDeleteAsync(ct);
                    new Messaging.AuditTrailWriter(db).Record(
                        "EXPERT_APPLICATION",
                        row.ApplicationId,
                        "EVIDENCE_ERASED",
                        null,
                        now,
                        new
                        {
                            versionId = id,
                            actorRole = "SYSTEM",
                            result = "SUCCESS",
                        }
                    );
                    await db.SaveChangesAsync(ct);
                    await Record("Confirmed");
                }
            }
            await tx.CommitAsync(ct);
        }
    }
}
