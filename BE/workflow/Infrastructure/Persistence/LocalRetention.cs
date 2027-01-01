using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.Features.Documents;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Storage;
using Microsoft.EntityFrameworkCore;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>Local maintenance for approved development databases and loopback storage.</summary>
public sealed class LocalRetention(
    WorkflowDbContext db,
    ILocalPrivacyJournal policy,
    TimeProvider clock,
    S3ObjectStorage storage,
    ID03SourcePreview? sources = null,
    LocalOfficialArchive? archive = null,
    IEnumerable<ITemporaryChatStore>? chatStores = null,
    RetentionStart? retentionStart = null,
    IRealtimeNotifier? realtime = null
) : ILocalRetention
{
    private ID03SourcePreview Sources => sources ?? throw new InvalidOperationException("Settlement source unavailable.");
    private LocalOfficialArchive Archive => archive ?? throw new InvalidOperationException("Official archive unavailable.");

    private sealed record Entry(Guid Id, string Kind, DateTimeOffset At, DateTimeOffset? Deadline);

    private sealed record QueueItem(Guid Id, string State);

    private readonly HashSet<Guid> noticeOwners = [];

    private async Task<int> RecordAsync(
        Guid id,
        string kind,
        Guid? owner,
        DateTimeOffset? deadline,
        CancellationToken ct
    )
    {
        var now = clock.GetUtcNow();
        var count = await db.Database.ExecuteSqlInterpolatedAsync(
            $"""
            INSERT INTO workspace.privacy_event_local(resource_id,kind,owner_id,occurred_at,deadline)
            VALUES ({id},{kind},{owner},{now},{deadline})
            ON CONFLICT(resource_id,kind) DO UPDATE SET deadline=excluded.deadline,
            owner_id=excluded.owner_id, occurred_at=excluded.occurred_at
            WHERE workspace.privacy_event_local.deadline IS DISTINCT FROM excluded.deadline
            """,
            ct
        );
        if (count > 0 && owner is Guid user && kind.EndsWith("-warning", StringComparison.Ordinal))
            noticeOwners.Add(user);
        return count;
    }

    public async Task<object> NoticesAsync(Guid userId, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        return await db
            .Database.SqlQuery<Entry>(
                $"""
                SELECT resource_id AS "Id", kind AS "Kind", occurred_at AS "At", deadline AS "Deadline"
                FROM workspace.privacy_event_local WHERE owner_id={userId} AND deadline>{now}
                AND kind IN ('draft-warning','draft-final-warning','chat-warning','archive-warning','working-warning')
                ORDER BY deadline
                """
            )
            .ToListAsync(ct);
    }

    public Task<object> DashboardAsync(CancellationToken ct) =>
        ReadDashboardAsync(db, clock, retentionStart, ct);

    internal static async Task<object> ReadDashboardAsync(
        WorkflowDbContext db,
        TimeProvider clock,
        RetentionStart? retentionStart,
        CancellationToken ct
    )
    {
        var events = await db
            .Database.SqlQuery<Entry>(
                $"""
                SELECT resource_id AS "Id", kind AS "Kind", occurred_at AS "At", deadline AS "Deadline"
                FROM workspace.privacy_event_local ORDER BY occurred_at DESC LIMIT 100
                """
            )
            .ToArrayAsync(ct);
        var requests = await db
            .Database.SqlQuery<QueueItem>(
                $"""
                SELECT id AS "Id", (state->'Request')::text AS "State"
                FROM workspace.document_erasure_local ORDER BY id DESC LIMIT 100
                """
            )
            .ToArrayAsync(ct);
        var documentIds = requests.Select(row => row.Id).ToArray();
        var titles = await db.Documents
            .Where(document => documentIds.Contains(document.Id))
            .Select(document => new { document.Id, document.Title })
            .ToDictionaryAsync(document => document.Id, document => document.Title, ct);
        var queue = requests
            .Select(row =>
            {
                var request =
                    System.Text.Json.JsonSerializer.Deserialize<DocumentErasure.Request>(row.State)
                    ?? throw new InvalidDataException();
                return new
                {
                    row.Id,
                    DocumentTitle = titles.GetValueOrDefault(row.Id),
                    request.RequestedAt,
                    request.IsComplete,
                    request.IsFullyComplete,
                    Held = request.Holds.Count(h => h.IsActive),
                    Retained = request.Copies.Count(c =>
                        c.Status == DocumentErasure.CopyStatus.Retained
                    ),
                    Pending = request.Copies.Count(c =>
                        c.Status != DocumentErasure.CopyStatus.Confirmed
                    ),
                    Manual = request.Copies.Any(c =>
                        c.Status == DocumentErasure.CopyStatus.ManualReview
                    ),
                    NextAttempt = request.Copies.Min(c => c.NextAttempt),
                };
            })
            .ToArray();
        var schedule = retentionStart is null
            ? null
            : await retentionStart.ScheduleAsync(db, clock.GetUtcNow(), ct);
        return new
        {
            Events = events,
            Requests = queue,
            Schedule = schedule,
        };
    }

    public Task SweepAsync(CancellationToken ct) => RunSweepAsync(false, ct);

    public Task SweepSharedAsync(CancellationToken ct) => RunSweepAsync(true, ct);

    private async Task RunSweepAsync(bool shared, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var receipt = Guid.NewGuid();
        noticeOwners.Clear();
        try
        {
            var start = retentionStart is null
                ? null
                : await retentionStart.ResolveAsync(db, now, ct);
            // FIX-06 01/05: no draft or chat expires before the announced start date
            if (start <= now)
            {
                await SweepChatsAsync(now, start.Value, shared, ct);
                await SweepDraftsAsync(now, ct, startsAt: start);
            }
            await ReviewArchiveAsync(now, shared, ct);
            if (!shared)
            {
                var cutoff = now.AddDays(-90);
                await db
                    .ChatAnswerReports.Where(r => r.ResolvedAt != null && r.ResolvedAt <= cutoff)
                    .ExecuteDeleteAsync(ct);
            }
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"""
                DELETE FROM workspace.privacy_event_local
                WHERE (kind IN ('sweep','sweep-failed') AND occurred_at < {now.AddDays(
                    -policy.ReadSetting("log", null)
                )})
                   OR (kind LIKE '%-warning' AND deadline <= {now})
                   OR (kind IN ('draft-erased','chat-erased') AND occurred_at < {now.AddMonths(
                    -12
                )})
                """,
                ct
            );
            await RecordAsync(receipt, "sweep", null, null, ct);
        }
        catch (Exception) when (!ct.IsCancellationRequested)
        {
            await RecordAsync(receipt, "sweep-failed", null, null, ct);
            throw;
        }
        finally
        {
            if (realtime != null && noticeOwners.Count > 0)
            {
                await realtime.ChangedAsync(
                    "privacy.retention",
                    noticeOwners,
                    [],
                    CancellationToken.None
                );
            }
        }
    }

    public async Task<bool> WithinDownloadWindowAsync(Guid caseId, CancellationToken ct)
    {
        var row = await db
            .ReviewCases.AsNoTracking()
            .Where(c => c.Id == caseId)
            .Select(c => new { c.Status, c.PaidAt })
            .SingleOrDefaultAsync(ct);
        if (row is null)
            return false;
        if (ReviewCase.OpenStatuses.Contains(row.Status))
            return true;
        if (row.PaidAt is null)
            return false;
        return ArchiveWindow.CanDownload(
            await Sources.SettlementAsync(caseId, ct),
            clock.GetUtcNow()
        );
    }

    public async Task<Stream?> LoadSnapshotAsync(
        DocumentVersion version,
        Guid owner,
        bool includeFile,
        CancellationToken ct
    )
    {
        if (!version.IsImmutable || version.ReviewCaseId is not Guid caseId)
            return null;
        var row = await db
            .ReviewCases.AsNoTracking()
            .Where(c =>
                c.Id == caseId && c.DocumentId == version.DocumentId && c.RequesterUserId == owner
            )
            .Select(c => new
            {
                c.Status,
                c.PaidAt,
                c.CompletedAt,
                c.SourceVersionId,
            })
            .SingleOrDefaultAsync(ct);
        if (row is null)
            throw Domain.Exceptions.WorkflowErrors.DocumentVersionNotFound(version.Id);
        if (
            row.Status
            is not (
                ReviewCaseStatus.Completed
                or ReviewCaseStatus.AutoConfirmed
                or ReviewCaseStatus.Resolved
            )
        )
        {
            return null;
        }
        if (
            row.PaidAt is null
            || (
                row.SourceVersionId != version.Id
                && version.VersionType != DocumentVersion.ExpertReviewed
            )
        )
        {
            throw Domain.Exceptions.WorkflowErrors.DocumentVersionNotFound(version.Id);
        }
        var settled = await Sources.SettlementAsync(caseId, ct);
        var now = clock.GetUtcNow();
        if (
            settled is null
            || !ArchiveWindow.CanDownload(settled, now)
            || settled < row.PaidAt
            || settled < row.CompletedAt
        )
        {
            throw Domain.Exceptions.WorkflowErrors.DocumentVersionNotFound(version.Id);
        }
        var exists = await db
            .Database.SqlQuery<Guid>(
                $"""SELECT version_id AS "Value" FROM official_local.snapshot WHERE case_id={caseId}"""
            )
            .AnyAsync(ct);
        if (!exists && !await Archive.CaptureAsync(caseId, settled.Value, now, ct))
            throw Domain.Exceptions.WorkflowErrors.DocumentVersionNotFound(version.Id);
        return (await Archive.ReadAsync(version, owner, settled.Value, now, includeFile, ct)).File;
    }

    private async Task ReviewArchiveAsync(DateTimeOffset now, bool shared, CancellationToken ct)
    {
        if (!shared)
        {
            await db.Database.ExecuteSqlRawAsync(
                """
                CREATE TABLE IF NOT EXISTS workspace.dispute_appeal_local (
                 dispute_id uuid PRIMARY KEY, closed_at timestamptz NOT NULL, appeal_end timestamptz NOT NULL,
                 confirmed_at timestamptz NOT NULL, CHECK (appeal_end >= closed_at))
                """,
                ct
            );
        }
        var closed = await db
            .ReviewCases.AsNoTracking()
            .Where(c => !ReviewCase.OpenStatuses.Contains(c.Status) && c.PaidAt != null)
            .Select(c => new
            {
                c.Id,
                c.RequesterUserId,
                c.CreatedAt,
                c.CompletedAt,
                c.Status,
                Last = c
                    .StatusHistories.Where(h => h.ToStatus == c.Status)
                    .Max(h => (DateTimeOffset?)h.CreatedAt),
            })
            .ToListAsync(ct);
        foreach (var item in closed)
        {
            int Setting(string key) => policy.ReadSetting(key, item.CreatedAt);
            var settled = shared ? null : await Sources.SettlementAsync(item.Id, ct);
            var dates = ArchiveWindow.Evaluate(
                item.CompletedAt ?? item.Last,
                settled,
                shared ? null : await DisputeEndAsync(db, item.Id, ct),
                Setting("working"),
                Setting("official"),
                Setting("evidence")
            );
            async Task Notice(string kind, DateTimeOffset? end, int days)
            {
                if (end > now && end <= now.AddDays(days))
                {
                    await RecordAsync(item.Id, kind, item.RequesterUserId, end, ct);
                }
                else
                {
                    await ClearWarningAsync(item.Id, kind, ct);
                }
            }
            await Notice("working-warning", dates.Working, Setting("workingNotice"));
            if (dates.Working <= now)
            {
                await RecordAsync(item.Id, "working-review", null, dates.Working, ct);
            }
            // The shared database has no isolated archive or settlement source.
            if (shared)
                continue;
            await Notice("archive-warning", dates.Download, Setting("officialNotice"));
            if (dates.Download is null || dates.Working is null)
            {
                await RecordAsync(item.Id, "missing-archive-anchor", null, null, ct);
            }
            else
            {
                await ClearWarningAsync(item.Id, "missing-archive-anchor", ct);
            }
            if (
                item.Status
                    is ReviewCaseStatus.Completed
                        or ReviewCaseStatus.AutoConfirmed
                        or ReviewCaseStatus.Resolved
                && settled is { } anchor
                && dates.Official > now
            )
            {
                if (await Archive.CaptureAsync(item.Id, anchor, now, ct))
                {
                    await RecordAsync(item.Id, "archive-sealed", null, dates.Official, ct);
                    await ClearWarningAsync(item.Id, "archive-review", ct);
                }
                else
                {
                    await RecordAsync(item.Id, "archive-review", null, dates.Official, ct);
                }
            }
            if (dates.Official <= now)
            {
                await RecordAsync(item.Id, "official-review", null, dates.Official, ct);
            }
            if (item.Status == ReviewCaseStatus.Resolved)
            {
                var disputes = await db
                    .ReviewDisputes.AsNoTracking()
                    .Where(d => d.ReviewCaseId == item.Id)
                    .Select(d => new { d.Id, d.ClosedAt })
                    .ToListAsync(ct);
                foreach (var dispute in disputes)
                {
                    var appealEnd = await db
                        .Database.SqlQuery<DateTimeOffset?>(
                            $"""
                            SELECT appeal_end AS "Value" FROM workspace.dispute_appeal_local
                            WHERE dispute_id={dispute.Id} AND closed_at={dispute.ClosedAt}
                            AND confirmed_at >= closed_at AND confirmed_at <= {now}
                            """
                        )
                        .SingleOrDefaultAsync(ct);
                    if (appealEnd == null)
                    {
                        await RecordAsync(dispute.Id, "missing-appeal-anchor", null, null, ct);
                        await ClearWarningAsync(dispute.Id, "secondary-review", ct);
                        continue;
                    }
                    await ClearWarningAsync(dispute.Id, "missing-appeal-anchor", ct);
                    var deadline = appealEnd.Value.AddDays(Setting("secondary"));
                    if (deadline <= now)
                        await RecordAsync(dispute.Id, "secondary-review", null, deadline, ct);
                    else
                        await ClearWarningAsync(dispute.Id, "secondary-review", ct);
                }
            }
            if (item.Status == ReviewCaseStatus.Resolved && dates.Evidence <= now)
            {
                await RecordAsync(item.Id, "evidence-review", null, dates.Evidence, ct);
            }
        }
    }

    private async Task SweepChatsAsync(
        DateTimeOffset now,
        DateTimeOffset start,
        bool shared,
        CancellationToken ct
    )
    {
        var chats = await db
            .Conversations.AsNoTracking()
            .Select(c => new
            {
                c.Id,
                c.CreatedAt,
                Last = c
                    .Messages.Where(m => m.Sender == ChatMessageSender.User)
                    .Max(m => (DateTimeOffset?)m.CreatedAt),
            })
            .ToListAsync(ct);
        foreach (var chat in chats)
        {
            var due = RetentionTransition.Due(
                chat.CreatedAt,
                chat.Last ?? chat.CreatedAt,
                start,
                policy.ReadSetting("history", chat.CreatedAt)
            );
            if (due > now.AddDays(policy.ReadSetting("chatNotice", chat.CreatedAt)))
            {
                await ClearWarningAsync(chat.Id, "chat-warning", ct);
                continue;
            }
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT id FROM workspace.conversation WHERE id={chat.Id} FOR UPDATE",
                ct
            );
            var row = await db
                .Conversations.AsNoTracking()
                .SingleOrDefaultAsync(c => c.Id == chat.Id, ct);
            if (row is null)
                continue;
            var last = await db
                .ChatMessages.Where(m =>
                    m.ConversationId == chat.Id && m.Sender == ChatMessageSender.User
                )
                .MaxAsync(m => (DateTimeOffset?)m.CreatedAt, ct);
            due = RetentionTransition.Due(
                row.CreatedAt,
                last ?? row.CreatedAt,
                start,
                policy.ReadSetting("history", row.CreatedAt)
            );
            if (due <= now)
            {
                if (
                    shared
                    && await db.ChatAnswerReports.AnyAsync(
                        report => report.ConversationId == chat.Id && report.ResolvedAt == null,
                        ct
                    )
                )
                {
                    await RecordAsync(chat.Id, "chat-review", null, due, ct);
                    await tx.CommitAsync(ct);
                    continue;
                }
                await db
                    .AiUsages.Where(u => u.ConversationId == chat.Id)
                    .ExecuteUpdateAsync(
                        set =>
                            set.SetProperty(u => u.ConversationId, (Guid?)null)
                                .SetProperty(u => u.QuestionId, (Guid?)null),
                        ct
                    );
                if (await db.Conversations.Where(c => c.Id == chat.Id).ExecuteDeleteAsync(ct) != 1)
                    continue;
                await ActivityAudit.QueueBulkAsync(
                    db,
                    ActivityAudit.Event(
                        UuidV7.NewGuid(),
                        "AI_CONVERSATION",
                        chat.Id,
                        "AI_CONVERSATION_EXPIRED",
                        null,
                        now,
                        new { actorRole = "SYSTEM", result = "SUCCESS" }
                    ),
                    ct
                );
                await ClearWarningAsync(chat.Id, "chat-warning", ct);
                await RecordAsync(chat.Id, "chat-erased", null, null, ct);
            }
            else if (due <= now.AddDays(policy.ReadSetting("chatNotice", row.CreatedAt)))
            {
                await RecordAsync(chat.Id, "chat-warning", row.UserId, due, ct);
            }
            else
            {
                await ClearWarningAsync(chat.Id, "chat-warning", ct);
            }
            await tx.CommitAsync(ct);
            if (due <= now)
            {
                foreach (var store in chatStores ?? [])
                    store.Clear(row.UserId, chat.Id, null);
            }
        }
    }

    private async Task ClearWarningAsync(Guid id, string kind, CancellationToken ct)
    {
        var owners = await db
            .Database.SqlQuery<Guid?>(
                $"DELETE FROM workspace.privacy_event_local WHERE resource_id={id} AND kind={kind} RETURNING owner_id AS \"Value\""
            )
            .ToListAsync(ct);
        foreach (var owner in owners.OfType<Guid>())
            noticeOwners.Add(owner);
    }

    private static async Task<DateTimeOffset?> DisputeEndAsync(
        WorkflowDbContext db,
        Guid caseId,
        CancellationToken ct
    ) =>
        ArchiveWindow.LastClosure(
            await db
                .ReviewDisputes.AsNoTracking()
                .Where(d => d.ReviewCaseId == caseId)
                .Select(d => d.ClosedAt)
                .ToListAsync(ct)
        );

    public Task<IReadOnlyList<PrivacyPolicy.Sample>> InventoryAsync(string key, CancellationToken ct) =>
        ReadInventoryAsync(db, clock, retentionStart, sources, key, ct);

    internal static async Task<IReadOnlyList<PrivacyPolicy.Sample>> ReadInventoryAsync(
        WorkflowDbContext db,
        TimeProvider clock,
        RetentionStart? retentionStart,
        ID03SourcePreview? sources,
        string key,
        CancellationToken ct
    )
    {
        var now = clock.GetUtcNow();
        var start =
            retentionStart is not null && key is "history" or "draft"
                ? await retentionStart.PeekAsync(db, ct)
                : null;
        var owners = new Dictionary<Guid, int>();
        var rows = new List<PrivacyPolicy.Sample>();
        void Add(Guid owner, DateTimeOffset last, int files, bool held, DateTimeOffset created)
        {
            if (!owners.ContainsKey(owner))
                owners.Add(owner, owners.Count);
            rows.Add(
                new(
                    key,
                    (int)(now - last).TotalDays,
                    owners[owner],
                    files,
                    held,
                    created,
                    last,
                    start
                )
            );
        }
        if (key == "history")
        {
            var chats = await db
                .Conversations.AsNoTracking()
                .Select(c => new
                {
                    c.UserId,
                    c.CreatedAt,
                    Last = c
                        .Messages.Where(m => m.Sender == ChatMessageSender.User)
                        .Max(m => (DateTimeOffset?)m.CreatedAt),
                })
                .ToListAsync(ct);
            foreach (var chat in chats)
                Add(chat.UserId, chat.Last ?? chat.CreatedAt, 0, false, chat.CreatedAt);
        }
        else if (key is "working" or "official" or "evidence")
        {
            var cases = await db
                .ReviewCases.AsNoTracking()
                .Where(c =>
                    c.PaidAt != null
                    && !ReviewCase.OpenStatuses.Contains(c.Status)
                    && (key != "evidence" || c.Status == ReviewCaseStatus.Resolved)
                )
                .Select(c => new
                {
                    c.Id,
                    c.DocumentId,
                    c.CreatedAt,
                    c.RequesterUserId,
                    c.CompletedAt,
                    Last = c
                        .StatusHistories.Where(h => h.ToStatus == c.Status)
                        .Max(h => (DateTimeOffset?)h.CreatedAt),
                    Files = db.DocumentVersions.Count(v =>
                        v.ReviewCaseId == c.Id && v.FileUrl != null
                    ) + db.ReviewAttachments.Count(a => a.ReviewCaseId == c.Id),
                })
                .ToListAsync(ct);
            var blocked = await db
                .Database.SqlQueryRaw<Guid>(
                    """SELECT id AS "Value" FROM workspace.document_erasure_local"""
                )
                .ToHashSetAsync(ct);
            foreach (var item in cases)
            {
                var closed = item.CompletedAt ?? item.Last;
                var anchor = key == "working"
                    ? closed
                    : await (sources ?? throw new InvalidOperationException()).SettlementAsync(item.Id, ct);
                if (key == "evidence" && anchor is { } settledAt)
                {
                    var ended = await DisputeEndAsync(db, item.Id, ct);
                    anchor =
                        ended > settledAt ? ended
                        : ended is null ? null
                        : settledAt;
                }
                var held =
                    blocked.Contains(item.DocumentId)
                    || anchor is null
                    || anchor > now
                    || (key != "working" && anchor < closed);
                if (key == "working")
                {
                    Add(item.RequesterUserId, anchor ?? now, item.Files, held, item.CreatedAt);
                    continue;
                }
                // Calendar anniversaries match ArchiveWindow, including leap-day settlements.
                var age = anchor.HasValue ? Math.Max(0, now.Year - anchor.Value.Year) : 0;
                if (anchor?.AddYears(age) > now)
                    age = Math.Max(0, age - 1);
                owners.TryAdd(item.RequesterUserId, owners.Count);
                rows.Add(
                    new(
                        key,
                        age,
                        owners[item.RequesterUserId],
                        item.Files,
                        held,
                        item.CreatedAt,
                        anchor
                    )
                );
            }
        }
        else if (key == "draft")
        {
            var drafts = await db
                .Documents.AsNoTracking()
                .Where(d =>
                    d.Status == Document.Draft
                    && d.Source != Document.SupportingFile
                    && d.VerifiedVersionId == null
                    && !db.ReviewCases.Any(c => c.DocumentId == d.Id)
                )
                .Select(d => new
                {
                    d.Id,
                    d.OwnerUserId,
                    d.CreatedAt,
                    Saved = d.InputSnapshots.Max(x => (DateTimeOffset?)x.CreatedAt),
                    Version = d.Versions.Max(v => (DateTimeOffset?)v.CreatedAt),
                    Files = d.Versions.Count(v => v.FileUrl != null),
                    Held = d.Versions.Any(v => v.IsImmutable || v.ReviewCaseId != null),
                })
                .ToListAsync(ct);
            var renewals = await db
                .Database.SqlQueryRaw<Renewal>(
                    """SELECT id AS "Id",renewed_at AS "Renewed" FROM workspace.draft_renewal_local"""
                )
                .ToDictionaryAsync(x => x.Id, ct);
            var pending = await db
                .Database.SqlQueryRaw<Guid>(
                    """SELECT id AS "Value" FROM workspace.document_erasure_local"""
                )
                .ToHashSetAsync(ct);
            foreach (var draft in drafts)
            {
                var last = new[]
                {
                    draft.CreatedAt,
                    draft.Saved ?? draft.CreatedAt,
                    draft.Version ?? draft.CreatedAt,
                    renewals.GetValueOrDefault(draft.Id)?.Renewed ?? draft.CreatedAt,
                }.Max();
                Add(
                    draft.OwnerUserId,
                    last,
                    draft.Files,
                    draft.Held || pending.Contains(draft.Id),
                    draft.CreatedAt
                );
            }
        }
        else
        {
            throw new InvalidOperationException(
                "Retroactive changes require a connected inventory."
            );
        }
        return rows;
    }

    private sealed record Renewal(Guid Id, DateTimeOffset Renewed);

    public async Task SweepClosingDraftsAsync(Guid subject, CancellationToken ct)
    {
        // Run only inside the fixture worker transaction that locked the pending ticket.
        if (
            subject == Guid.Empty
            || db.Database.CurrentTransaction is null
            || !await db
                .Database.SqlQuery<Guid>(
                    $"""
                    SELECT ticket AS "Value" FROM identity.closure_local
                    WHERE subject={subject} AND 'Workflow'=ANY(pending)
                    """
                )
                .AnyAsync(ct)
        )
        {
            throw new InvalidOperationException("A pending closure is required.");
        }
        await SweepDraftsAsync(clock.GetUtcNow(), ct, subject);
    }

    private async Task SweepDraftsAsync(
        DateTimeOffset now,
        CancellationToken ct,
        Guid? closingOwner = null,
        DateTimeOffset? startsAt = null
    )
    {
        var drafts = await db
            .Documents.AsNoTracking()
            .Where(d =>
                (closingOwner == null || d.OwnerUserId == closingOwner)
                && d.Status == Document.Draft
                && d.Source != Document.SupportingFile
                && d.VerifiedVersionId == null
                && !db.ReviewCases.Any(c => c.DocumentId == d.Id)
            )
            .Select(d => new { d.Id, d.OwnerUserId })
            .ToListAsync(ct);
        foreach (var draft in drafts)
        {
            await using var tx = closingOwner is null
                ? await db.Database.BeginTransactionAsync(ct)
                : null;
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT id FROM workspace.document WHERE id={draft.Id} FOR UPDATE",
                ct
            );
            var row = await db
                .Documents.AsNoTracking()
                .Where(d =>
                    d.Id == draft.Id
                    && (closingOwner == null || d.OwnerUserId == closingOwner)
                    && d.Status == Document.Draft
                    && d.Source != Document.SupportingFile
                    && d.VerifiedVersionId == null
                    && !db.ReviewCases.Any(c => c.DocumentId == d.Id)
                )
                .Select(d => new
                {
                    d.Id,
                    d.OwnerUserId,
                    d.CreatedAt,
                    Saved = d.InputSnapshots.Max(s => (DateTimeOffset?)s.CreatedAt),
                    Version = d.Versions.Max(v => (DateTimeOffset?)v.CreatedAt),
                })
                .SingleOrDefaultAsync(ct);
            if (
                row is null
                || await db
                    .Database.SqlQuery<Guid>(
                        $"""SELECT id AS "Value" FROM workspace.document_erasure_local WHERE id={draft.Id}"""
                    )
                    .AnyAsync(ct)
            )
            {
                continue;
            }
            var renewed = await db
                .Database.SqlQuery<DateTimeOffset?>(
                    $"""SELECT renewed_at AS "Value" FROM workspace.draft_renewal_local WHERE id={draft.Id}"""
                )
                .SingleOrDefaultAsync(ct);
            var last = new[]
            {
                row.CreatedAt,
                row.Saved ?? row.CreatedAt,
                row.Version ?? row.CreatedAt,
            }.Max();
            int Rule(string key) => policy.ReadSetting(key, row.CreatedAt);
            var window = DraftRetention.Evaluate(
                now,
                row.CreatedAt,
                last,
                renewed,
                Rule("draft"),
                Rule("first"),
                Rule("last"),
                Rule("renew") == 1,
                startsAt
            );
            if (closingOwner is null && window.FirstNotice)
            {
                var kind = window.LastNotice ? "draft-final-warning" : "draft-warning";
                await ClearWarningAsync(
                    row.Id,
                    window.LastNotice ? "draft-warning" : "draft-final-warning",
                    ct
                );
                await RecordAsync(row.Id, kind, row.OwnerUserId, window.ExpiresAt, ct);
            }
            else
            {
                await ClearWarningAsync(row.Id, "draft-warning", ct);
                await ClearWarningAsync(row.Id, "draft-final-warning", ct);
            }
            if (closingOwner is not null || window.ExpiresAt <= now)
            {
                var versions = await db
                    .DocumentVersions.AsNoTracking()
                    .Where(v => v.DocumentId == row.Id)
                    .ToArrayAsync(ct);
                if (
                    versions.Any(v =>
                        v.IsImmutable
                        || v.ReviewCaseId.HasValue
                        || (
                            v.FileUrl != null
                            && v.FileUrl != $"documents/{row.Id}/{v.Id}"
                            && v.FileUrl != $"d03/{v.Id:N}"
                        )
                    )
                )
                {
                    await RecordAsync(row.Id, "classification-required", null, null, ct);
                    if (tx is not null)
                        await tx.CommitAsync(ct);
                    continue;
                }
                var keys = versions.Select(v => v.FileUrl).OfType<string>().Distinct().ToArray();
                if (
                    await db.DocumentVersions.AnyAsync(
                        v =>
                            v.DocumentId != row.Id && v.FileUrl != null && keys.Contains(v.FileUrl),
                        ct
                    )
                )
                {
                    await RecordAsync(row.Id, "shared-reference", null, null, ct);
                    if (tx is not null)
                        await tx.CommitAsync(ct);
                    continue;
                }
                // Persist the work before touching any object. Recheck the locked inventory on the next pass.
                var pending = await db
                    .Database.SqlQuery<DateTimeOffset>(
                        $"""SELECT deadline AS "Value" FROM workspace.privacy_event_local WHERE resource_id={row.Id} AND kind='draft-pending'"""
                    )
                    .ToArrayAsync(ct);
                if (!pending.Contains(window.ExpiresAt))
                {
                    await RecordAsync(row.Id, "draft-pending", null, window.ExpiresAt, ct);
                }
                else
                {
                    foreach (var key in keys)
                    {
                        if (!await storage.EraseAndConfirmAsync(key, ct))
                            throw new IOException("Storage did not confirm draft erasure.");
                    }
                    await db
                        .DocumentVersions.Where(v => v.DocumentId == row.Id)
                        .ExecuteDeleteAsync(ct);
                    await db
                        .InputSnapshots.Where(s => s.DocumentId == row.Id)
                        .ExecuteDeleteAsync(ct);
                    await db.Documents.Where(d => d.Id == row.Id).ExecuteDeleteAsync(ct);
                    foreach (var version in versions.Where(v => v.FileUrl != null))
                    {
                        await ActivityAudit.QueueBulkAsync(
                            db,
                            ActivityAudit.Event(
                                UuidV7.NewGuid(),
                                "DOCUMENT",
                                row.Id,
                                "DRAFT_FILE_ERASED",
                                null,
                                now,
                                new
                                {
                                    versionId = version.Id,
                                    version = version.VersionNo,
                                    actorRole = "SYSTEM",
                                    reasonCode = closingOwner == null
                                        ? "EXPIRED"
                                        : "ACCOUNT_CLOSURE",
                                    result = "SUCCESS",
                                }
                            ),
                            ct
                        );
                    }
                    await ClearWarningAsync(row.Id, "draft-pending", ct);
                    await RecordAsync(row.Id, "draft-erased", null, null, ct);
                }
            }
            if (tx is not null)
                await tx.CommitAsync(ct);
        }
    }
}
