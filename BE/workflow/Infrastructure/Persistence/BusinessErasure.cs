using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.Features.Documents;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Exceptions;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Storage;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;
using static Caps.Workflow.Application.Features.Documents.DocumentErasure;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>Serializes case holds and erasure passes against the same document in PostgreSQL.</summary>
public sealed class BusinessErasure(
    WorkflowDbContext db,
    S3ObjectStorage storage,
    WorkCalendar calendar,
    TimeProvider clock,
    BusinessErasure.BusinessErasureReviewers reviewers,
    ILocalPrivacyJournal? privacy = null,
    RetentionStart? retentionStart = null
) : IBusinessErasure
{
    /// <summary>Explicit reviewer delegation for the isolated local environment.</summary>
    public sealed record BusinessErasureReviewers(
        IReadOnlySet<Guid> Ids,
        IReadOnlyDictionary<Guid, IReadOnlySet<Guid>> HoldCasesByReviewer,
        IReadOnlySet<Guid>? ExternalReviewers = null
    );

    private sealed record Journal(Request Request, Dictionary<Guid, string> ObjectKeys);

    private enum CopyKind
    {
        Object,
        Summary,
        DraftExtracts,
        Export,
    }

    private sealed record Inventory(StoredCopy[] Copies, bool Verified);

    private sealed record StoredCopy(
        Guid Id,
        Guid VersionId,
        string Key,
        Guid? CaseId = null,
        CopyKind Kind = CopyKind.Object,
        Guid? DisputeId = null,
        Guid? FileId = null,
        bool HasPayload = false
    )
    {
        public bool HasExpectedKey(Guid documentId) =>
            CaseId is { } caseId
                ? Key == $"review-cases/{caseId}/{Id}"
                : Key == $"d03/{Id:N}" || Key == $"documents/{documentId}/{Id}";
    }

    public async Task<bool> IsExportBlockedAsync(
        Guid documentId,
        Guid versionId,
        CancellationToken ct
    )
    {
        var state = await db
            .Database.SqlQuery<string>(
                $"""SELECT state::text AS "Value" FROM workspace.document_erasure_local WHERE id = {documentId}"""
            )
            .SingleOrDefaultAsync(ct);
        if (state is null)
            return false;

        var journal =
            JsonSerializer.Deserialize<Journal>(state)
            ?? throw Conflict("The erasure journal could not be read.");
        return await IsExportBlockedAsync(journal, versionId, ct);
    }

    private async Task<bool> IsExportBlockedAsync(
        Journal journal,
        Guid versionId,
        CancellationToken ct
    )
    {
        if (!journal.Request.IsSubmitted)
            return false;

        var exportId = DerivedId(ExportKey(versionId));
        if (
            journal.Request.Copies.Any(copy =>
                copy.Id == exportId && copy.Status == CopyStatus.Confirmed
            )
        )
        {
            return true;
        }

        if (journal.Request.Holds.Any(hold => hold.VersionId == versionId && hold.IsActive))
            return false;

        return !await db
            .ReviewDisputes.Where(dispute => dispute.Status == ReviewDispute.Open)
            .Join(
                db.ReviewCases,
                dispute => dispute.ReviewCaseId,
                review => review.Id,
                (_, review) => review
            )
            .AnyAsync(
                review =>
                    review.DocumentId == journal.Request.Id && review.SourceVersionId == versionId,
                ct
            );
    }

    /// <summary>Replays confirmed deletions from a verified recovery journal while access is quarantined.</summary>
    public Task ReplayConfirmedAsync(string verifiedJournal, CancellationToken ct)
    {
        var journal =
            JsonSerializer.Deserialize<Journal>(verifiedJournal)
            ?? throw Conflict("The recovery journal could not be read.");
        RequireSubmittedRequest(journal);

        return WithLockAsync(
            journal.Request.Id,
            async (_, token) =>
            {
                await CheckOwnerAsync(journal.Request.Id, journal.Request.OwnerId, token);
                var inventory = await ReadInventoryAsync(journal.Request.Id, journal, token);
                CheckReplayInventory(journal, inventory);
                var byId = inventory.Copies.ToDictionary(copy => copy.Id);

                var replayed = await ReapplyConfirmedAsync(
                    journal.Request,
                    (id, cancellation) =>
                    {
                        var copy = byId[id];
                        return copy.Kind == CopyKind.Export
                            ? IsExportBlockedAsync(journal, copy.VersionId, cancellation)
                            : EraseCopyAsync(journal.Request.Id, copy, cancellation);
                    },
                    token
                );
                if (!replayed)
                {
                    throw Conflict(
                        "Recovery erasure failed to confirm one or more recorded copies."
                    );
                }

                var restoredInventory = await ReadInventoryAsync(
                    journal.Request.Id,
                    journal,
                    token
                );
                var verified = CheckReplayInventory(journal, restoredInventory);
                if (
                    verified.Request.Copies.Count(copy => copy.Status == CopyStatus.Confirmed)
                    != journal.Request.Copies.Count(copy => copy.Status == CopyStatus.Confirmed)
                )
                {
                    throw Conflict(
                        "Recovered data is still present for a previously confirmed copy."
                    );
                }

                return verified;
            },
            ct
        );
    }

    private static Journal CheckReplayInventory(Journal journal, Inventory inventory)
    {
        var recorded = journal.Request.Copies;
        if (
            !inventory.Verified
            || inventory.Copies.Length != recorded.Length
            || journal.ObjectKeys.Count != recorded.Length
            || recorded.Select(copy => copy.Id).Distinct().Count() != recorded.Length
        )
        {
            throw Conflict("The restored inventory does not match the recovery journal.");
        }

        return Refresh(journal, inventory);
    }

    public async Task<bool> HasCaseHoldAsync(Guid caseId, CancellationToken ct)
    {
        var review = await FindCaseAsync(caseId, ct);
        var state = await db
            .Database.SqlQuery<string>(
                $"""SELECT state::text AS "Value" FROM workspace.document_erasure_local WHERE id = {review.DocumentId}"""
            )
            .SingleOrDefaultAsync(ct);
        if (state is null)
            return false;

        var journal =
            JsonSerializer.Deserialize<Journal>(state)
            ?? throw Conflict("The erasure journal could not be read.");
        return journal.Request.Holds.Any(hold =>
            hold.VersionId == review.SourceVersionId && hold.IsActive
        );
    }

    private async Task<string[]?> PersonalFilesAsync(Guid id, Guid owner, CancellationToken ct)
    {
        var draft = await db.Documents.AnyAsync(d =>
            d.Id == id && d.OwnerUserId == owner && d.Status == Document.Draft
            && (d.Source == Document.ExternalFile || d.Source == "TEMPLATE")
            && d.VerifiedVersionId == null
            && !db.ReviewCases.Any(c => c.DocumentId == id), ct);
        if (!draft)
            return null;

        var versions = await db.DocumentVersions.AsNoTracking()
            .Where(v => v.DocumentId == id)
            .Select(v => new { v.Id, v.IsImmutable, v.ReviewCaseId, v.FileUrl })
            .ToArrayAsync(ct);
        if (versions.Any(v => v.IsImmutable || v.ReviewCaseId.HasValue
            || (v.FileUrl != null && v.FileUrl != $"documents/{id}/{v.Id}")))
        {
            return null;
        }
        var keys = versions.Select(v => v.FileUrl).OfType<string>().ToArray();
        var ids = versions.Select(v => v.Id).ToArray();
        if (await db.ReviewCases.AnyAsync(c => ids.Contains(c.SourceVersionId), ct)
            || await db.DocumentVersions.AnyAsync(v =>
                v.DocumentId != id && v.FileUrl != null && keys.Contains(v.FileUrl), ct)
            || await db.ReviewAttachments.AnyAsync(a => keys.Contains(a.FileUrl), ct))
        {
            return null;
        }
        return keys;
    }

    private Task<bool> HasJournalAsync(Guid id, CancellationToken ct) =>
        db.Database.SqlQuery<Guid>(
            $"""SELECT id AS "Value" FROM workspace.document_erasure_local WHERE id={id}"""
        ).AnyAsync(ct);

    public async Task<bool> CanDeleteDirectlyAsync(Guid documentId, Guid actorId, CancellationToken ct)
    {
        await CheckOwnerAsync(documentId, actorId, ct);
        return !await HasJournalAsync(documentId, ct)
            && await PersonalFilesAsync(documentId, actorId, ct) != null;
    }

    public async Task DeletePersonalAsync(Guid documentId, Guid actorId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT id FROM workspace.document WHERE id={documentId} AND owner_user_id={actorId} FOR UPDATE", ct);
        await CheckOwnerAsync(documentId, actorId, ct);
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT id FROM workspace.document_version WHERE document_id={documentId} FOR UPDATE", ct);
        if (await HasJournalAsync(documentId, ct))
            throw WorkflowErrors.DocumentErasureRequired();
        var keys = await PersonalFilesAsync(documentId, actorId, ct)
            ?? throw WorkflowErrors.DocumentErasureRequired();
        foreach (var key in keys)
        {
            if (!await storage.EraseAndConfirmAsync(key, ct))
                throw Conflict("Storage has not confirmed draft deletion.");
        }
        await db.Documents.Where(d => d.Id == documentId && d.OwnerUserId == actorId)
            .ExecuteDeleteAsync(ct);
        await tx.CommitAsync(ct);
    }

    public Task<Request> SubmitAsync(Guid documentId, Guid actorId, CancellationToken ct) =>
        WithLockAsync(
            documentId,
            async (entry, token) =>
            {
                await CheckOwnerAsync(documentId, actorId, token);
                if (entry == null && await PersonalFilesAsync(documentId, actorId, token) != null)
                    throw Conflict("Delete this personal draft directly.");
                var inventory = await ReadInventoryAsync(documentId, entry, token);
                if (entry?.Request.IsSubmitted == true)
                    return await ReassessAsync(Refresh(entry, inventory), token);

                var request = Start(
                    documentId,
                    actorId,
                    actorId,
                    clock.GetUtcNow(),
                    inventory.Copies.Select(copy => new Copy(copy.Id, copy.VersionId))
                ) with
                {
                    InventoryVerified = inventory.Verified,
                    Holds = entry?.Request.Holds ?? [],
                };
                var journal = new Journal(
                    request,
                    inventory.Copies.ToDictionary(copy => copy.Id, copy => copy.Key)
                );
                return await ReassessAsync(journal, token);
            },
            ct
        );

    public Task<Request> ReadAsync(Guid documentId, Guid actorId, CancellationToken ct) =>
        WithLockAsync(
            documentId,
            async (entry, token) =>
            {
                await CheckOwnerAsync(documentId, actorId, token);
                var journal = RequireSubmittedRequest(entry);
                return await ReassessAsync(
                    Refresh(journal, await ReadInventoryAsync(documentId, journal, token)),
                    token
                );
            },
            ct
        );

    public Task<Guid[]> DueRetriesAsync(CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        return db.Database.SqlQuery<Guid>(
            $"""
            SELECT e.id AS "Value"
            FROM workspace.document_erasure_local e
            WHERE EXISTS (
                SELECT 1 FROM jsonb_array_elements(e.state->'Request'->'Copies') c
                WHERE c->>'Status' = {((int)CopyStatus.NeedsRetry).ToString(System.Globalization.CultureInfo.InvariantCulture)}
                  AND (c->>'NextAttempt')::timestamptz <= {now}
            )
            ORDER BY e.id LIMIT 50
            """
        ).ToArrayAsync(ct);
    }

    public async Task<Request?> RetryScheduledAsync(Guid documentId, CancellationToken ct)
    {
        var attempted = false;
        var result = await RunAsync(documentId, null, () => attempted = true, ct);
        return attempted ? result : null;
    }

    public Task<Request> RetryAsync(Guid documentId, Guid actorId, CancellationToken ct) =>
        RunAsync(documentId, actorId, null, ct);

    private Task<Request> RunAsync(Guid documentId, Guid? actorId, Action? onRetry, CancellationToken ct) =>
        WithLockAsync(
            documentId,
            async (entry, token) =>
            {
                var journal = RequireSubmittedRequest(entry);
                await CheckOwnerAsync(documentId, actorId ?? journal.Request.OwnerId, token);
                var inventory = await ReadInventoryAsync(documentId, journal, token);
                journal = await ReassessAsync(Refresh(journal, inventory), token);
                var now = clock.GetUtcNow();
                if (onRetry != null)
                {
                    if (!journal.Request.InventoryVerified
                        || journal.Request.Holds.Any(h => h.IsActive)
                        || journal.Request.Copies.Any(c => c.Status == CopyStatus.AwaitingDispute)
                        || !journal.Request.Copies.Any(c => c.Status == CopyStatus.NeedsRetry && c.NextAttempt <= now))
                    {
                        return journal;
                    }
                    onRetry();
                }
                if (journal.Request.Copies.Any(copy => copy.Status == CopyStatus.AwaitingDispute))
                {
                    throw Conflict("A pending copy is still in an open dispute.");
                }

                var byId = inventory.Copies.ToDictionary(copy => copy.Id);
                var result = await ProcessAsync(
                    journal.Request,
                    (id, cancellation) => EraseCopyAsync(documentId, byId[id], cancellation),
                    (_, _) => Task.CompletedTask,
                    token,
                    clock.GetUtcNow(),
                    PrivacyDeadlines.Start(journal.Request.RequestedAt, false, calendar).CompleteBy,
                    scheduledOnly: onRetry != null
                );
                journal = journal with { Request = result };
                return result.Copies.All(copy => copy.Status == CopyStatus.Confirmed)
                    ? await ReassessAsync(
                        Refresh(journal, await ReadInventoryAsync(documentId, journal, token)),
                        token
                    )
                    : journal;
            },
            ct
        );

    private async Task<Journal> ReassessAsync(Journal journal, CancellationToken ct)
    {
        if (!journal.Request.IsSubmitted)
            return journal;

        var openVersions = await db
            .ReviewDisputes.Where(dispute => dispute.Status == ReviewDispute.Open)
            .Join(
                db.ReviewCases,
                dispute => dispute.ReviewCaseId,
                review => review.Id,
                (_, review) => review
            )
            .Where(review => review.DocumentId == journal.Request.Id)
            .Select(review => review.SourceVersionId)
            .Distinct()
            .ToArrayAsync(ct);
        // A closed official record remains under review until an explicit disposition decision.
        var official = await db
            .DocumentVersions.AsNoTracking()
            .Where(v =>
                v.DocumentId == journal.Request.Id
                && v.IsImmutable
                && db.ReviewCases.Any(c =>
                    c.Id == v.ReviewCaseId
                    && c.DocumentId == v.DocumentId
                    && c.PaidAt != null
                    && (
                        c.Status == ReviewCaseStatus.Completed
                        || c.Status == ReviewCaseStatus.AutoConfirmed
                        || c.Status == ReviewCaseStatus.Resolved
                    )
                )
            )
            .Select(v => v.Id)
            .ToArrayAsync(ct);
        var request = Reassess(journal.Request, openVersions.ToHashSet(), official.ToHashSet());
        return ReferenceEquals(request, journal.Request)
            ? journal
            : journal with
            {
                Request = request,
            };
    }

    private async Task<Inventory> ReadInventoryAsync(
        Guid documentId,
        Journal? journal,
        CancellationToken ct
    )
    {
        var versions = await db
            .DocumentVersions.AsNoTracking()
            .Where(version => version.DocumentId == documentId && version.FileUrl != null)
            .Select(version => new StoredCopy(
                version.Id,
                version.Id,
                version.FileUrl!,
                null,
                CopyKind.Object,
                null,
                null,
                false
            ))
            .ToArrayAsync(ct);
        var attachments = await db
            .ReviewCases.AsNoTracking()
            .Where(review => review.DocumentId == documentId)
            .Join(
                db.ReviewAttachments.AsNoTracking(),
                review => review.Id,
                attachment => attachment.ReviewCaseId,
                (review, attachment) =>
                    new StoredCopy(
                        attachment.Id,
                        review.SourceVersionId,
                        attachment.FileUrl,
                        review.Id,
                        CopyKind.Object,
                        null,
                        null,
                        false
                    )
            )
            .ToArrayAsync(ct);
        var copies = versions.Concat(attachments).ToList();
        if (copies.Any(copy => !copy.HasExpectedKey(documentId)))
            throw Conflict("This local document does not have an eligible file inventory.");

        await AddDraftCopiesAsync(documentId, journal, copies, ct);
        var previewsVerified = await AddDisputeCopiesAsync(documentId, journal, copies, ct);
        if (
            copies.Count == 0
            || copies.Select(copy => copy.Id).Distinct().Count() != copies.Count
            || copies.Select(copy => copy.Key).Distinct(StringComparer.Ordinal).Count()
                != copies.Count
        )
        {
            throw Conflict("This local document does not have an eligible file inventory.");
        }

        return new Inventory(copies.ToArray(), previewsVerified);
    }

    private static Journal Refresh(Journal journal, Inventory inventory)
    {
        var current = inventory.Copies.ToDictionary(copy => copy.Id);
        if (
            journal.Request.Copies.Any(copy =>
                !current.TryGetValue(copy.Id, out var stored)
                || !journal.ObjectKeys.TryGetValue(copy.Id, out var key)
                || stored.Key != key
                || stored.VersionId != copy.VersionId
            )
        )
        {
            throw Conflict("The stored file inventory has changed since the erasure request.");
        }

        var additions = inventory
            .Copies.Where(copy => !journal.ObjectKeys.ContainsKey(copy.Id))
            .ToArray();
        if (
            additions.Any(copy =>
                copy.Kind == CopyKind.Object
                && !copy.Key.Contains("/previews/", StringComparison.Ordinal)
            )
        )
        {
            throw Conflict("The stored file inventory has changed since the erasure request.");
        }

        var reopened = journal
            .Request.Copies.Where(copy =>
                copy.Status == CopyStatus.Confirmed && current[copy.Id].HasPayload
            )
            .Select(copy => copy.Id)
            .ToHashSet();
        if (
            additions.Length == 0
            && reopened.Count == 0
            && inventory.Verified == journal.Request.InventoryVerified
        )
        {
            return journal;
        }

        return new Journal(
            journal.Request with
            {
                Copies =
                [
                    .. journal.Request.Copies.Select(copy =>
                        reopened.Contains(copy.Id)
                            ? copy with
                            {
                                Status = CopyStatus.Pending,
                            }
                            : copy
                    ),
                    .. additions.Select(copy => new Copy(copy.Id, copy.VersionId)),
                ],
                InventoryVerified = inventory.Verified,
                InventoryRevision = checked(journal.Request.InventoryRevision + 1),
            },
            inventory.Copies.ToDictionary(copy => copy.Id, copy => copy.Key)
        );
    }

    private static Guid DerivedId(string key) =>
        new(SHA256.HashData(Encoding.UTF8.GetBytes(key)).AsSpan(0, 16));

    private static string ExportKey(Guid versionId) => $"generated/export/{versionId:N}";

    private static bool WasRecorded(Journal? journal, string key) =>
        journal?.ObjectKeys.ContainsKey(DerivedId(key)) == true;

    private async Task AddDraftCopiesAsync(
        Guid documentId,
        Journal? journal,
        List<StoredCopy> copies,
        CancellationToken ct
    )
    {
        var versions = await db
            .DocumentVersions.AsNoTracking()
            .Where(version => version.DocumentId == documentId)
            .Select(version => new
            {
                version.Id,
                HasExport = version.VersionType != Document.ExternalFile,
                HasExtracts = version.Citations != null
                    || version.DraftAssessment != null
                    || version.DraftIssues != null,
            })
            .ToArrayAsync(ct);

        foreach (var version in versions)
        {
            var extracts = $"db/draft-extracts/{version.Id:N}";
            if (version.HasExtracts || WasRecorded(journal, extracts))
            {
                copies.Add(
                    new StoredCopy(
                        DerivedId(extracts),
                        version.Id,
                        extracts,
                        Kind: CopyKind.DraftExtracts,
                        HasPayload: version.HasExtracts
                    )
                );
            }
            if (version.HasExport)
            {
                var export = ExportKey(version.Id);
                copies.Add(
                    new StoredCopy(DerivedId(export), version.Id, export, Kind: CopyKind.Export)
                );
            }
        }
    }

    private async Task<bool> AddDisputeCopiesAsync(
        Guid documentId,
        Journal? journal,
        List<StoredCopy> copies,
        CancellationToken ct
    )
    {
        var cases = await db
            .ReviewCases.AsNoTracking()
            .Where(review => review.DocumentId == documentId)
            .Select(review => new { review.Id, review.SourceVersionId })
            .ToArrayAsync(ct);
        var caseIds = cases.Select(review => review.Id).ToArray();
        var disputes = db
            .ReviewDisputes.AsNoTracking()
            .Where(dispute => caseIds.Contains(dispute.ReviewCaseId));
        var facts = await db.Set<DisputeFileAccess>()
            .AsNoTracking()
            .Join(
                disputes,
                row => row.DisputeId,
                dispute => dispute.Id,
                (row, dispute) =>
                    new
                    {
                        dispute.ReviewCaseId,
                        row.DisputeId,
                        row.FileId,
                        HasFacts = row.PreviewKind != null
                            || row.PreviewAmount != null
                            || row.PreviewPage != null,
                    }
            )
            .ToArrayAsync(ct);
        var published = await db.Set<DisputeFileEvent>()
            .AsNoTracking()
            .Where(entry => entry.Action == "PUBLISH_IMAGE_PREVIEW")
            .Join(
                disputes,
                entry => entry.DisputeId,
                dispute => dispute.Id,
                (entry, dispute) =>
                    new
                    {
                        dispute.ReviewCaseId,
                        entry.FileId,
                        Revision = entry.ReasonCode,
                    }
            )
            .ToArrayAsync(ct);

        var verified = true;
        foreach (var review in cases)
        {
            foreach (var row in facts.Where(row => row.ReviewCaseId == review.Id))
            {
                var key = $"db/dispute-summary/{row.DisputeId:N}/{row.FileId:N}";
                if (row.HasFacts || WasRecorded(journal, key))
                {
                    copies.Add(
                        new StoredCopy(
                            DerivedId(key),
                            review.SourceVersionId,
                            key,
                            Kind: CopyKind.Summary,
                            DisputeId: row.DisputeId,
                            FileId: row.FileId,
                            HasPayload: row.HasFacts
                        )
                    );
                }
            }

            var prefix = $"review-cases/{review.Id}/previews/";
            var listed = await storage.ListErasureObjectsAsync(prefix, ct);
            verified &= listed is not null;
            var present = new HashSet<string>(listed ?? [], StringComparer.Ordinal);
            var keys = new HashSet<string>(present, StringComparer.Ordinal);
            if (journal is not null)
            {
                keys.UnionWith(
                    journal.ObjectKeys.Values.Where(key =>
                        key.StartsWith(prefix, StringComparison.Ordinal)
                    )
                );
            }
            foreach (var entry in published.Where(entry => entry.ReviewCaseId == review.Id))
            {
                if (
                    entry.FileId is not { } fileId
                    || !Guid.TryParseExact(entry.Revision, "N", out var revision)
                )
                {
                    throw Conflict("A published preview has an invalid stored identity.");
                }
                keys.Add($"{prefix}{fileId:N}/{revision:N}.png");
            }
            foreach (var key in keys)
            {
                if (!IsPreviewKey(key, prefix))
                    throw Conflict("A document preview has an invalid storage key.");
                var id = DerivedId(key);
                copies.Add(
                    new StoredCopy(
                        id,
                        review.SourceVersionId,
                        key,
                        HasPayload: present.Contains(key)
                    )
                );
            }
        }
        return verified;
    }

    private static bool IsPreviewKey(string key, string prefix)
    {
        if (!key.StartsWith(prefix, StringComparison.Ordinal))
            return false;
        var parts = key[prefix.Length..].Split('/');
        return parts.Length == 2
            && Guid.TryParseExact(parts[0], "N", out _)
            && parts[1].EndsWith(".png", StringComparison.Ordinal)
            && Guid.TryParseExact(parts[1][..^4], "N", out _);
    }

    private async Task<bool> EraseCopyAsync(Guid documentId, StoredCopy copy, CancellationToken ct)
    {
        if (copy.Kind == CopyKind.Object)
            return await storage.EraseAndConfirmAsync(copy.Key, ct);
        if (copy.Kind == CopyKind.Export)
            return await IsExportBlockedAsync(documentId, copy.VersionId, ct);
        if (copy.Kind == CopyKind.Summary)
        {
            var rows = db.Set<DisputeFileAccess>()
                .Where(row => row.DisputeId == copy.DisputeId && row.FileId == copy.FileId);
            await rows.ExecuteUpdateAsync(
                set =>
                    set.SetProperty(row => row.PreviewKind, (string?)null)
                        .SetProperty(row => row.PreviewAmount, (long?)null)
                        .SetProperty(row => row.PreviewPage, (int?)null),
                ct
            );
            return !await rows.AnyAsync(
                row =>
                    row.PreviewKind != null || row.PreviewAmount != null || row.PreviewPage != null,
                ct
            );
        }

        var versions = db.DocumentVersions.Where(version =>
            version.DocumentId == documentId && version.Id == copy.VersionId
        );
        await versions.ExecuteUpdateAsync(
            set =>
                set.SetProperty(version => version.Citations, (string?)null)
                    .SetProperty(version => version.DraftAssessment, (string?)null)
                    .SetProperty(version => version.DraftIssues, (string?)null),
            ct
        );
        return !await versions.AnyAsync(
            version =>
                version.Citations != null
                || version.DraftAssessment != null
                || version.DraftIssues != null,
            ct
        );
    }

    public async Task ProposeAsync(
        Guid caseId,
        Guid holdId,
        Guid actorId,
        bool emergency,
        string? reason,
        CancellationToken ct
    )
    {
        var review = await FindCaseAsync(caseId, ct);
        await WithLockAsync(
            review.DocumentId,
            async (entry, token) =>
            {
                var assigned = await db.ReviewDisputes.AnyAsync(
                    dispute =>
                        dispute.ReviewCaseId == caseId
                        && dispute.AssignedStaffId == actorId
                        && dispute.Status == ReviewDispute.Open,
                    token
                );
                if (!assigned)
                    throw CommonErrors.Forbidden();

                var now = clock.GetUtcNow();
                var journal =
                    entry
                    ?? new Journal(
                        new Request(review.DocumentId, review.RequesterId, default, [], [])
                        {
                            IsSubmitted = false,
                        },
                        []
                    );
                var result = ProposeHold(
                    journal.Request,
                    holdId,
                    caseId,
                    actorId,
                    review.SourceVersionId,
                    new Staff(actorId, true, false),
                    string.IsNullOrWhiteSpace(reason)
                        ? "Preserve the reviewed source version for the assigned dispute."
                        : reason.Trim(),
                    emergency,
                    now,
                    emergency
                        ? calendar.AddWorkingDays(now, privacy?.ReadSetting("emergency", now) ?? 2)
                        : now.AddDays(privacy?.ReadSetting("review", now) ?? 30)
                );
                await ActivityAudit.QueueBulkAsync(
                    db,
                    ActivityAudit.Event(
                        Guid.NewGuid(),
                        "REVIEW_CASE",
                        caseId,
                        emergency ? "CASE_HOLD_EMERGENCY" : "CASE_HOLD_PROPOSED",
                        actorId,
                        now,
                        new
                        {
                            correlationId = holdId,
                            versionId = review.SourceVersionId,
                            result = "SUCCESS",
                        }
                    ),
                    token
                );
                return await ReassessAsync(journal with { Request = result }, token);
            },
            ct
        );
    }

    public Task DecideAsync(
        Guid caseId,
        Guid holdId,
        Guid actorId,
        bool release,
        CancellationToken ct
    ) =>
        ApplyHoldDecisionAsync(
            caseId,
            holdId,
            actorId,
            release ? "CASE_HOLD_RELEASED" : "CASE_HOLD_APPROVED",
            (request, staff, now) =>
                release
                    ? ReleaseHold(request, holdId, staff, now)
                    : ApproveHold(request, holdId, staff, now, ReviewDays(request, holdId)),
            ct
        );

    public Task RenewAsync(
        Guid caseId,
        Guid holdId,
        Guid actorId,
        string reason,
        CancellationToken ct
    ) =>
        ApplyHoldDecisionAsync(
            caseId,
            holdId,
            actorId,
            "CASE_HOLD_RENEWED",
            (request, staff, now) =>
                RenewHold(request, holdId, staff, reason.Trim(), now, ReviewDays(request, holdId)),
            ct
        );

    private int ReviewDays(Request request, Guid holdId) =>
        privacy?.ReadSetting("review", request.Holds.Single(h => h.Id == holdId).ProposedAt) ?? 30;

    private async Task ApplyHoldDecisionAsync(
        Guid caseId,
        Guid holdId,
        Guid actorId,
        string action,
        Func<Request, Staff, DateTimeOffset, Request> decide,
        CancellationToken ct
    )
    {
        if (!GetAssignedHoldCases(actorId).Contains(caseId))
            throw CommonErrors.Forbidden();
        var review = await FindCaseAsync(caseId, ct);
        await WithLockAsync(
            review.DocumentId,
            async (entry, token) =>
            {
                var journal = RequireRequest(entry);
                if (!journal.Request.Holds.Any(hold => hold.Id == holdId && hold.CaseId == caseId))
                    throw CommonErrors.NotFound();
                var staff = new Staff(actorId, false, true);
                var now = clock.GetUtcNow();
                var request = decide(journal.Request, staff, now);
                await ActivityAudit.QueueBulkAsync(
                    db,
                    ActivityAudit.Event(
                        Guid.NewGuid(),
                        "REVIEW_CASE",
                        caseId,
                        action,
                        actorId,
                        now,
                        new
                        {
                            correlationId = holdId,
                            versionId = review.SourceVersionId,
                            result = "SUCCESS",
                        }
                    ),
                    token
                );
                return await ReassessAsync(journal with { Request = request }, token);
            },
            ct
        );
    }

    public async Task<IReadOnlyList<HoldWork>> ListHoldWorkAsync(Guid actorId, CancellationToken ct)
    {
        var assignedCases = GetAssignedHoldCases(actorId);
        var assignedCaseIds = assignedCases.Select(id => id.ToString("D")).ToArray();
        var states = await db
            .Database.SqlQuery<string>(
                $"""
                SELECT state::text AS "Value" FROM workspace.document_erasure_local
                WHERE EXISTS (
                    SELECT 1 FROM jsonb_array_elements(state -> 'Request' -> 'Holds') AS entry(hold)
                    WHERE hold ->> 'CaseId' = ANY ({assignedCaseIds})
                )
                """
            )
            .ToArrayAsync(ct);
        var holds = states
            .Select(state =>
                JsonSerializer.Deserialize<Journal>(state)
                ?? throw Conflict("The erasure journal could not be read.")
            )
            .SelectMany(journal => journal.Request.Holds)
            .Where(hold =>
                assignedCases.Contains(hold.CaseId)
                && hold.ReleasedAt is null
                && hold.ProposedBy != actorId
            )
            .ToArray();
        var cases = holds.Select(hold => hold.CaseId).Distinct().ToArray();
        var closed = await db
            .ReviewDisputes.AsNoTracking()
            .Where(dispute => cases.Contains(dispute.ReviewCaseId))
            .ToDictionaryAsync(dispute => dispute.ReviewCaseId, dispute => dispute.ClosedAt, ct);
        var now = clock.GetUtcNow();
        var work = new List<HoldWork>();
        foreach (var hold in holds)
        {
            if (hold.WorkDue(now, closed.GetValueOrDefault(hold.CaseId)) is { } kind)
                work.Add(new HoldWork(hold.CaseId, hold.Id, hold.VersionId, kind, hold.ReviewAt));
        }

        return work.OrderBy(item => item.Kind)
            .ThenBy(item => item.ReviewAt)
            .ThenBy(item => item.HoldId)
            .ToArray();
    }

    private IReadOnlySet<Guid> GetAssignedHoldCases(Guid actorId) =>
        reviewers.HoldCasesByReviewer.TryGetValue(actorId, out var cases)
            ? cases
            : throw CommonErrors.Forbidden();

    private void RequireReviewer(Guid actorId)
    {
        if (!reviewers.Ids.Contains(actorId))
            throw CommonErrors.Forbidden();
    }

    public async Task<D03Retention.Preview> PreviewRetentionAsync(
        Guid actorId,
        Guid? documentId,
        IReadOnlyList<D03Retention.Basis> bases,
        bool restrictionsCleared,
        CancellationToken ct
    )
    {
        RequireReviewer(actorId);
        var held = false;
        if (documentId is { } id)
        {
            if (!await db.Documents.AsNoTracking().AnyAsync(document => document.Id == id, ct))
                throw CommonErrors.NotFound();

            var state = await db
                .Database.SqlQuery<string>(
                    $"""SELECT state::text AS "Value" FROM workspace.document_erasure_local WHERE id = {id}"""
                )
                .SingleOrDefaultAsync(ct);
            var journal = state is null
                ? null
                : JsonSerializer.Deserialize<Journal>(state)
                    ?? throw Conflict("The erasure journal could not be read.");
            held =
                journal?.Request.Holds.Any(hold => hold.IsActive) == true
                || await db
                    .ReviewDisputes.Where(dispute => dispute.Status == ReviewDispute.Open)
                    .Join(
                        db.ReviewCases,
                        dispute => dispute.ReviewCaseId,
                        review => review.Id,
                        (_, review) => review
                    )
                    .AnyAsync(review => review.DocumentId == id, ct);
        }

        var now = clock.GetUtcNow();
        var start =
            retentionStart is not null
            && bases.Any(b => b.Kind is D03Retention.Kind.Draft or D03Retention.Kind.ChatHistory)
                ? await retentionStart.PeekAsync(db, ct)
                : null;
        return D03Retention.Evaluate(
            bases,
            now,
            restrictionsCleared,
            held,
            privacy is null ? null : privacy.ReadSetting,
            start
        );
    }

    private void RequireExternalReviewer(Guid actorId)
    {
        if (reviewers.ExternalReviewers?.Contains(actorId) != true)
            RequireReviewer(actorId);
    }

    private async Task<(ExternalLocation[] Absent, bool CaseFileOpened)> InspectScopeAsync(
        Request request, CancellationToken ct
    )
    {
        var absent = new List<ExternalLocation>();
        var owner = request.OwnerId;
        var id = request.Id;
        if (!await db.Conversations.AnyAsync(c => c.UserId == owner, ct)
            && !await db.ChatAnswerReports.AnyAsync(r => r.ReporterUserId == owner, ct))
        {
            absent.Add(ExternalLocation.Chatbox);
        }

        var cases = db.ReviewCases.Where(c => c.DocumentId == id
            || db.DocumentVersions.Any(v => v.DocumentId == id && v.Id == c.SourceVersionId));
        // Supporting files can be shared independently of the main case document.
        if (!await cases.AnyAsync(ct)
            && await db.Documents.AnyAsync(d => d.Id == id && d.OwnerUserId == owner
                && d.Source != Document.SupportingFile, ct)
            && !await db.ReviewAttachments.AnyAsync(a => db.DocumentVersions.Any(v =>
                v.DocumentId == id && v.FileUrl != null && v.FileUrl == a.FileUrl), ct))
        {
            absent.Add(ExternalLocation.Recipient);
        }

        var opened = await db.CaseFileOpens.AnyAsync(f => cases.Any(c => c.Id == f.ReviewCaseId), ct);
        return (absent.ToArray(), opened);
    }

    public async Task<(Request Request, ExternalLocation[] Absent, bool CaseFileOpened)> ReadExternalScopeAsync(
        Guid documentId, Guid actorId, CancellationToken ct
    )
    {
        RequireExternalReviewer(actorId);
        var request = await WithLockAsync(
            documentId,
            (entry, _) =>
            {
                var journal = RequireSubmittedRequest(entry);
                if (journal.Request.OwnerId == actorId)
                    throw CommonErrors.Forbidden();
                return Task.FromResult(journal);
            },
            ct
        );
        var scope = await InspectScopeAsync(request, ct);
        return (request, scope.Absent, scope.CaseFileOpened);
    }

    private sealed record CaseSource(Guid DocumentId, Guid SourceVersionId, Guid RequesterId);

    private async Task<CaseSource> FindCaseAsync(Guid caseId, CancellationToken ct) =>
        await db
            .ReviewCases.Where(review => review.Id == caseId)
            .Select(review => new CaseSource(
                review.DocumentId,
                review.SourceVersionId,
                review.RequesterUserId
            ))
            .SingleOrDefaultAsync(ct)
        ?? throw CommonErrors.NotFound();

    public async Task<DraftRetention> DraftAsync(
        Guid documentId,
        Guid actorId,
        bool renew,
        CancellationToken ct
    )
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var connection = (NpgsqlConnection)db.Database.GetDbConnection();
        var existing = (NpgsqlTransaction)transaction.GetDbTransaction();
        await ExecuteAsync(
            connection,
            existing,
            "SELECT id FROM workspace.document WHERE id = $1 FOR UPDATE",
            documentId,
            null,
            ct
        );
        var document =
            await db
                .Documents.AsNoTracking()
                .Where(d =>
                    d.Id == documentId
                    && d.OwnerUserId == actorId
                    && d.Status == Document.Draft
                    && d.Source != Document.SupportingFile
                    && d.VerifiedVersionId == null
                )
                .Select(d => new
                {
                    d.CreatedAt,
                    Saved = d.InputSnapshots.Max(s => (DateTimeOffset?)s.CreatedAt),
                    Version = d.Versions.Max(v => (DateTimeOffset?)v.CreatedAt),
                })
                .SingleOrDefaultAsync(ct)
            ?? throw CommonErrors.NotFound();
        if (
            await db.ReviewCases.AnyAsync(c => c.DocumentId == documentId, ct)
            || await ExecuteAsync(
                connection,
                existing,
                "SELECT id FROM workspace.document_erasure_local WHERE id = $1",
                documentId,
                null,
                ct
            ) != null
        )
        {
            throw CommonErrors.NotFound();
        }
        var last = await ExecuteAsync(
            connection,
            existing,
            "SELECT renewed_at FROM workspace.draft_renewal_local WHERE id = $1",
            documentId,
            null,
            ct
        );
        var now = clock.GetUtcNow();
        // PostgreSQL timestamps have microsecond precision. Return the same deadline on a reload.
        now = now.AddTicks(-(now.Ticks % TimeSpan.TicksPerMicrosecond));
        int Get(string key, int fallback) =>
            privacy?.ReadSetting(key, document.CreatedAt) ?? fallback;
        var startsAt = retentionStart is null
            ? null
            : await retentionStart.ResolveAsync(db, now, ct);
        DraftRetention Calculate(DateTimeOffset? at) =>
            DraftRetention.Evaluate(
                now,
                document.CreatedAt,
                new[]
                {
                    document.CreatedAt,
                    document.Saved ?? document.CreatedAt,
                    document.Version ?? document.CreatedAt,
                }.Max(),
                at,
                Get("draft", 90),
                Get("first", 14),
                Get("last", 3),
                Get("renew", 1) == 1,
                startsAt
            );
        var state = Calculate(last is DateTime date ? new DateTimeOffset(date) : null);
        if (renew)
        {
            if (!state.CanRenew)
                throw Conflict("Draft renewal is unavailable.");
            await ExecuteAsync(
                connection,
                existing,
                "INSERT INTO workspace.draft_renewal_local (id, renewed_at) VALUES ($1, CAST($2 AS timestamptz)) ON CONFLICT (id) DO UPDATE SET renewed_at = EXCLUDED.renewed_at",
                documentId,
                now.ToString("O", System.Globalization.CultureInfo.InvariantCulture),
                ct
            );
            await ExecuteAsync(
                connection,
                existing,
                "DELETE FROM workspace.privacy_event_local WHERE resource_id=$1 AND kind IN ('draft-warning','draft-final-warning')",
                documentId,
                null,
                ct
            );
            state = Calculate(now);
        }
        await transaction.CommitAsync(ct);
        return state;
    }

    private async Task CheckOwnerAsync(Guid documentId, Guid actorId, CancellationToken ct)
    {
        if (
            !await db.Documents.AnyAsync(
                document => document.Id == documentId && document.OwnerUserId == actorId,
                ct
            )
        )
        {
            throw CommonErrors.NotFound();
        }
    }

    private async Task<Request> WithLockAsync(
        Guid documentId,
        Func<Journal?, CancellationToken, Task<Journal>> change,
        CancellationToken ct
    )
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var connection = (NpgsqlConnection)db.Database.GetDbConnection();
        var existing = (NpgsqlTransaction)transaction.GetDbTransaction();
        await ExecuteAsync(
            connection,
            existing,
            "SELECT id FROM workspace.document WHERE id = $1 FOR UPDATE",
            documentId,
            null,
            ct
        );
        var raw = await ExecuteAsync(
            connection,
            existing,
            "SELECT state::text FROM workspace.document_erasure_local WHERE id = $1",
            documentId,
            null,
            ct
        );
        var before = raw is string payload ? JsonSerializer.Deserialize<Journal>(payload) : null;
        Journal after;
        try
        {
            after = await change(before, ct);
        }
        catch (UnauthorizedAccessException)
        {
            throw CommonErrors.Forbidden();
        }
        catch (InvalidOperationException exception)
        {
            throw Conflict(exception.Message);
        }
        if (!ReferenceEquals(before, after))
        {
            await ExecuteAsync(
                connection,
                existing,
                "INSERT INTO workspace.document_erasure_local (id, state) VALUES ($1, CAST($2 AS jsonb)) ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state",
                documentId,
                JsonSerializer.Serialize(after),
                ct
            );
        }

        await transaction.CommitAsync(ct);
        return after.Request;
    }

    private static async Task<object?> ExecuteAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction transaction,
        string sql,
        Guid id,
        string? payload,
        CancellationToken ct
    )
    {
        await using var command = new NpgsqlCommand(sql, connection, transaction);
        command.Parameters.AddWithValue(id);
        if (payload is not null)
            command.Parameters.AddWithValue(payload);
        return await command.ExecuteScalarAsync(ct);
    }

    private static Journal RequireRequest(Journal? entry) => entry ?? throw CommonErrors.NotFound();

    private static Journal RequireSubmittedRequest(Journal? entry) =>
        entry?.Request.IsSubmitted == true ? entry : throw CommonErrors.NotFound();

    private static AppException Conflict(string message) =>
        new(ErrorType.Conflict, "DOCUMENT_ERASURE_CONFLICT", message);
}
