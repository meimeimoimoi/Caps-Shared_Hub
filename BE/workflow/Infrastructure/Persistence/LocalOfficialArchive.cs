using System.Security.Cryptography;
using System.Text.Json;
using Caps.Workflow.Application.Features.Documents;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Security;
using Caps.Workflow.Infrastructure.Storage;
using Microsoft.EntityFrameworkCore;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>Write-once local snapshots. Only the ordinary owner route can open a released version.</summary>
public sealed class LocalOfficialArchive(
    WorkflowDbContext db,
    WorkflowContentProtection protection,
    S3ObjectStorage storage
)
{
    private sealed record Frozen(Guid Owner, string Type, string Content, string Hash, string? Key);

    private sealed record Row(string Payload, byte[]? Attachment, DateTimeOffset Settlement);

    public const string Schema = """
        CREATE SCHEMA IF NOT EXISTS official_local;
        CREATE TABLE IF NOT EXISTS official_local.snapshot (
            case_id uuid NOT NULL, document_id uuid NOT NULL, version_id uuid NOT NULL,
            settled_at timestamptz NOT NULL, recorded_at timestamptz NOT NULL,
            payload text NOT NULL, attachment bytea NULL,
            PRIMARY KEY(case_id,version_id), CHECK(recorded_at >= settled_at));
        CREATE OR REPLACE FUNCTION official_local.reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Snapshot is read-only'; END $$;
        CREATE OR REPLACE TRIGGER snapshot_readonly BEFORE UPDATE OR DELETE OR TRUNCATE
            ON official_local.snapshot FOR EACH STATEMENT EXECUTE FUNCTION official_local.reject_change();
        """;

    private static string Purpose(Guid doc, Guid review, Guid version, DateTimeOffset settled) =>
        $"official/{doc:N}/{review:N}/{version:N}/{settled.ToUnixTimeMilliseconds()}";

    public async Task<bool> CaptureAsync(
        Guid caseId,
        DateTimeOffset settled,
        DateTimeOffset now,
        CancellationToken ct
    )
    {
        if (settled > now)
        {
            return false;
        }
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var review = await db.ReviewCases.AsNoTracking().SingleAsync(c => c.Id == caseId, ct);
        if (
            review.Status
                is not (
                    ReviewCaseStatus.Completed
                    or ReviewCaseStatus.AutoConfirmed
                    or ReviewCaseStatus.Resolved
                )
            || review.PaidAt is null
            || settled < review.PaidAt
            || settled < review.CompletedAt
        )
        {
            return false;
        }
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT id FROM workspace.document WHERE id={review.DocumentId} FOR UPDATE",
            ct
        );
        if (
            !await db.Documents.AnyAsync(
                d => d.Id == review.DocumentId && d.OwnerUserId == review.RequesterUserId,
                ct
            )
            || await db
                .Database.SqlQuery<Guid>(
                    $"""SELECT id AS "Value" FROM workspace.document_erasure_local WHERE id={review.DocumentId} AND (state->'Request'->>'IsSubmitted')::boolean IS DISTINCT FROM false"""
                )
                .AnyAsync(ct)
        )
        {
            return false;
        }

        var versions = await db
            .DocumentVersions.AsNoTracking()
            .Where(v =>
                v.DocumentId == review.DocumentId
                && v.IsImmutable
                && v.ReviewCaseId == caseId
                && (
                    v.Id == review.SourceVersionId
                    || v.VersionType == DocumentVersion.ExpertReviewed
                )
            )
            .ToArrayAsync(ct);
        if (!versions.Any(v => v.Id == review.SourceVersionId))
        {
            return false;
        }
        var existing = await db
            .Database.SqlQuery<Guid>(
                $"""SELECT version_id AS "Value" FROM official_local.snapshot WHERE case_id={caseId} AND settled_at={settled}"""
            )
            .ToHashSetAsync(ct);
        if (existing.Count != 0)
            return existing.SetEquals(versions.Select(v => v.Id));
        if (
            await db
                .Database.SqlQuery<Guid>(
                    $"""SELECT version_id AS "Value" FROM official_local.snapshot WHERE case_id={caseId}"""
                )
                .AnyAsync(ct)
        )
        {
            return false;
        }
        var timeline = await db
            .ReviewStatusHistories.AsNoTracking()
            .Where(h => h.ReviewCaseId == caseId)
            .OrderBy(h => h.CreatedAt)
            .Select(h => new
            {
                h.FromStatus,
                h.ToStatus,
                h.CreatedAt,
                h.ActorUserId,
            })
            .ToArrayAsync(ct);
        var messages = await db
            .CaseMessages.AsNoTracking()
            .Where(m => m.ReviewCaseId == caseId)
            .OrderBy(m => m.CreatedAt)
            .Select(m => new
            {
                m.SenderRole,
                m.Content,
                m.CreatedAt,
            })
            .ToArrayAsync(ct);
        foreach (var version in versions)
        {
            var purpose = Purpose(review.DocumentId, caseId, version.Id, settled);
            byte[]? file = null;
            if (version.VersionType == Document.ExternalFile)
            {
                var key = version.FileUrl;
                if (
                    key != $"documents/{review.DocumentId}/{version.Id}"
                    && key != $"d03/{version.Id:N}"
                )
                {
                    return false;
                }
                await using var stream = await storage.OpenAsync(key, ct);
                await using var buffer = new MemoryStream();
                await stream.CopyToAsync(buffer, ct);
                var bytes = buffer.ToArray();
                if (!Matches(bytes, version.ContentHash))
                {
                    return false;
                }
                file = protection.ProtectFile(bytes, "official-local", purpose);
            }
            var snapshot = new Frozen(
                review.RequesterUserId,
                version.VersionType,
                version.Content,
                version.ContentHash,
                version.FileUrl
            );
            var json = JsonSerializer.Serialize(
                new
                {
                    snapshot,
                    Evidence = version.Id == review.SourceVersionId
                        ? new
                        {
                            review.AgreedContractVersion,
                            review.CreatedAt,
                            review.Result,
                            review.ReviewSummary,
                            review.Citations,
                            review.CannotVerifyReason,
                            timeline,
                            messages,
                        }
                        : null,
                }
            );
            var payload = protection.ProtectColumn(json, purpose, false);
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"""
                INSERT INTO official_local.snapshot(case_id,document_id,version_id,settled_at,recorded_at,payload,attachment)
                VALUES ({caseId},{review.DocumentId},{version.Id},{settled},{now},{payload},{file})
                """,
                ct
            );
        }
        await tx.CommitAsync(ct);
        return true;
    }

    private static bool Matches(byte[] bytes, string hash) =>
        string.Equals(
            Convert.ToHexString(SHA256.HashData(bytes)),
            hash,
            StringComparison.OrdinalIgnoreCase
        );

    public async Task<(DocumentVersion Version, Stream? File)> ReadAsync(
        DocumentVersion version,
        Guid owner,
        DateTimeOffset settled,
        DateTimeOffset now,
        bool includeFile,
        CancellationToken ct
    )
    {
        if (
            !version.IsImmutable
            || version.ReviewCaseId is not Guid caseId
            || !ArchiveWindow.CanDownload(settled, now)
        )
        {
            throw Domain.Exceptions.WorkflowErrors.DocumentVersionNotFound(version.Id);
        }
        var row = await db
            .Database.SqlQuery<Row>(
                $"""
                SELECT payload AS "Payload", CASE WHEN {includeFile} THEN attachment END AS "Attachment", settled_at AS "Settlement"
                FROM official_local.snapshot WHERE case_id={caseId} AND document_id={version.DocumentId} AND version_id={version.Id}
                """
            )
            .SingleOrDefaultAsync(ct);
        if (row is null || row.Settlement != settled)
            throw Domain.Exceptions.WorkflowErrors.DocumentVersionNotFound(version.Id);
        var purpose = Purpose(version.DocumentId, caseId, version.Id, settled);
        using var json = JsonDocument.Parse(protection.ReadColumn(row.Payload, purpose, false));
        var snapshot = json.RootElement.GetProperty("snapshot").Deserialize<Frozen>();
        if (snapshot is null || snapshot.Owner != owner || snapshot.Type != version.VersionType)
            throw Domain.Exceptions.WorkflowErrors.DocumentVersionNotFound(version.Id);
        version.Content = snapshot.Content;
        version.ContentHash = snapshot.Hash;
        version.FileUrl = snapshot.Key;
        if (!includeFile || snapshot.Key is null)
            return (version, null);
        if (row.Attachment is null)
            throw Domain.Exceptions.WorkflowErrors.DocumentVersionNotFound(version.Id);
        await using var input = new MemoryStream(row.Attachment, writable: false);
        await using var opened = await protection.ReadFileAsync(
            input,
            input.Length,
            WorkflowContentProtection.FileFormatVersion,
            "official-local",
            purpose,
            ReviewAttachment.MaxBytes,
            ct
        );
        await using var buffer = new MemoryStream();
        await opened.CopyToAsync(buffer, ct);
        var bytes = buffer.ToArray();
        if (!Matches(bytes, snapshot.Hash))
            throw Domain.Exceptions.WorkflowErrors.DocumentVersionNotFound(version.Id);
        return (version, await storage.CheckArchivedAsync(snapshot.Key, bytes, ct));
    }
}
