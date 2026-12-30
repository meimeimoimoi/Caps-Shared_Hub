using System.Net.Http.Json;
using System.Text.Json;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Application.Features.Documents;
using Caps.Workflow.Domain.Review;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using static Caps.Workflow.Application.Features.Documents.D03SourceEvidence;

namespace Caps.Workflow.Infrastructure.Integrations;

/// <summary>Reconciles read-only, case-scoped evidence from local D03 sources.</summary>
public sealed class D03SourcePreview(
    HttpClient http,
    IConfiguration configuration,
    WorkflowDbContext db,
    IBusinessErasure erasure,
    BusinessErasure.BusinessErasureReviewers reviewers
) : ID03SourcePreview
{
    private const int Limit = 100;

    private static readonly string[] AuditActions =
    [
        "OPEN_REDACTED_SUMMARY",
        "OPEN_IMAGE_PREVIEW",
        "DENY_IMAGE_PREVIEW",
        "IMAGE_PREVIEW_READ_FAILED",
        "ALLOW_ORIGINAL",
        "DENY_ORIGINAL",
        "ORIGINAL_PREPARED",
        "ORIGINAL_READ_FAILED",
        "SERVER_WRITE_COMPLETED",
        "SEND_FAILED",
        "SEND_INTERRUPTED",
    ];

    public async Task<Result> ReadAsync(
        Guid documentId,
        Guid actorId,
        Selection selection,
        CancellationToken ct
    )
    {
        if (!reviewers.Ids.Contains(actorId))
            throw CommonErrors.Forbidden();

        var ownerId =
            await db
                .Documents.AsNoTracking()
                .Where(document => document.Id == documentId)
                .Select(document => (Guid?)document.OwnerUserId)
                .SingleOrDefaultAsync(ct)
            ?? throw CommonErrors.NotFound();
        if (ownerId == actorId)
            throw CommonErrors.Forbidden();

        var auditKinds = selection.AuditKinds ?? [];
        if (
            auditKinds.Any(kind =>
                kind
                    is not (
                        D03Retention.Kind.SecurityAudit
                        or D03Retention.Kind.DisputeAudit
                        or D03Retention.Kind.PolicyAudit
                    )
            )
            || (
                selection.CaseId is null
                && (selection.AuditEventId is not null || auditKinds.Length != 0)
            )
        )
        {
            throw new AppException(
                ErrorType.Validation,
                "D03_INVALID_SOURCE_SCOPE",
                "Select supported audit rules for a review case."
            );
        }

        Chat? chat = null;
        if (selection.ConversationId is { } conversationId)
        {
            chat = await ReadChatAsync(
                documentId,
                actorId,
                ownerId,
                conversationId,
                selection.RestrictionsCleared,
                ct
            );
        }

        if (selection.CaseId is not { } caseId)
            return new Result(null, chat, null);
        if (
            !await db
                .ReviewCases.AsNoTracking()
                .AnyAsync(review => review.Id == caseId && review.DocumentId == documentId, ct)
        )
        {
            throw CommonErrors.NotFound();
        }

        var settlement = await LoadSettlementAsync(caseId, ct);
        var billing =
            settlement?.CaseId == caseId
                ? new Billing(true, settlement.SettledAt)
                : new Billing(false, null);
        var audit = await ReadAuditAsync(
            documentId,
            actorId,
            caseId,
            selection,
            auditKinds,
            billing.SettledAt,
            ct
        );
        return new Result(billing, chat, audit);
    }

    private Task<Settlement?> LoadSettlementAsync(Guid caseId, CancellationToken ct) =>
        ReadAsync<Settlement>("Billing", $"internal/escrows/{caseId:D}/settlement-date", true, ct);

    public async Task<DateTimeOffset?> SettlementAsync(Guid caseId, CancellationToken ct)
    {
        var row = await LoadSettlementAsync(caseId, ct);
        return row?.CaseId == caseId ? row.SettledAt : null;
    }

    private async Task<Chat> ReadChatAsync(
        Guid documentId,
        Guid actorId,
        Guid ownerId,
        Guid conversationId,
        bool cleared,
        CancellationToken ct
    )
    {
        var conversation = await db
            .Conversations.AsNoTracking()
            .Where(row => row.Id == conversationId)
            .Select(row => new { row.UserId, row.CreatedAt })
            .SingleOrDefaultAsync(ct);
        if (conversation is not null && conversation.UserId != ownerId)
            throw CommonErrors.NotFound();

        var reports = await db.ChatAnswerReports.CountAsync(
            row => row.ConversationId == conversationId && row.ReporterUserId == ownerId,
            ct
        );
        if (conversation is null && reports == 0)
            throw CommonErrors.NotFound();

        var messages = db
            .ChatMessages.AsNoTracking()
            .Where(row => row.ConversationId == conversationId);
        var count = conversation is not null ? await messages.CountAsync(ct) : 0;
        var lastUser = conversation is not null
            ? await messages
                .Where(row => row.Sender == ChatMessageSender.User)
                .MaxAsync(row => (DateTimeOffset?)row.CreatedAt, ct)
            : null;
        var retention = await erasure.PreviewRetentionAsync(
            actorId,
            documentId,
            [
                new(D03Retention.Kind.ChatHistory, lastUser ?? conversation?.CreatedAt, null)
                {
                    CreatedAt = conversation?.CreatedAt,
                },
            ],
            cleared && reports == 0,
            ct
        );
        return new Chat(conversation is not null, count, reports, lastUser, retention);
    }

    private async Task<Audit> ReadAuditAsync(
        Guid documentId,
        Guid actorId,
        Guid caseId,
        Selection selection,
        D03Retention.Kind[] kinds,
        DateTimeOffset? settledAt,
        CancellationToken ct
    )
    {
        var work = await db.Set<DisputeFileEvent>()
            .AsNoTracking()
            .Where(row => AuditActions.Contains(row.Action))
            .Join(
                db.ReviewDisputes.Where(dispute => dispute.ReviewCaseId == caseId),
                row => row.DisputeId,
                dispute => dispute.Id,
                (row, _) => row
            )
            .OrderBy(row => row.Id)
            .Take(Limit + 1)
            .Select(row => new
            {
                Event = new AuditEvent(row.Id, row.At),
                Pending = db.EventOutbox.Any(entry => entry.Id == row.Id && entry.SentAt == null),
            })
            .ToArrayAsync(ct);

        var notification = await ReadAsync<NotificationInventory>(
            "Notification",
            $"internal/dispute-audit-holds/{caseId:D}/inventory",
            true,
            ct
        );
        using var archiveTimeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        archiveTimeout.CancelAfter(TimeSpan.FromSeconds(12));
        AuditEvent[]? archived;
        try
        {
            archived = await ReadArchiveAsync(caseId, archiveTimeout.Token);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            archived = null;
        }
        var notified =
            notification is { Complete: true, Events.Length: <= Limit }
            && notification.CaseId == caseId
                ? notification.Events
                : null;
        var expected = work.Select(row => Normalize(row.Event)).ToHashSet();
        var matched =
            work.Length <= Limit
            && !work.Any(row => row.Pending)
            && notified is not null
            && archived is not null
            && notified.Length == expected.Count
            && archived.Length == expected.Count
            && expected.SetEquals(notified.Select(Normalize))
            && expected.SetEquals(archived.Select(Normalize));
        var selected = work.FirstOrDefault(row =>
            row.Event.EventId == selection.AuditEventId
        )?.Event.At;
        var disputeEnd = ArchiveWindow.LastClosure(
            await db
                .ReviewDisputes.AsNoTracking()
                .Where(d => d.ReviewCaseId == caseId)
                .Select(d => d.ClosedAt)
                .ToListAsync(ct)
        );
        var bases = kinds
            .Distinct()
            .Select(kind =>
                kind == D03Retention.Kind.DisputeAudit
                    ? new D03Retention.Basis(kind, settledAt, disputeEnd)
                    : new D03Retention.Basis(kind, selected, null)
            )
            .ToArray();
        var configuredHold = HasConfiguredHold(caseId);
        var restrictionsCleared =
            selection.RestrictionsCleared && matched && selected.HasValue && !configuredHold;
        var retention = configuredHold
            ? new D03Retention.Preview(D03Retention.Status.OnHold, null)
            : await erasure.PreviewRetentionAsync(
                actorId,
                documentId,
                bases,
                restrictionsCleared,
                ct
            );
        return new Audit(
            work.Length,
            notified?.Length,
            archived?.Length,
            matched,
            selected,
            retention
        );
    }

    private bool HasConfiguredHold(Guid caseId) =>
        configuration
            .GetSection("SensitiveAudit:HeldRecordIds")
            .GetChildren()
            .Any(entry => !Guid.TryParse(entry.Value, out var id) || id == caseId);

    private async Task<AuditEvent[]?> ReadArchiveAsync(Guid caseId, CancellationToken ct)
    {
        var prefix = $"fix-07/dispute-audit/{caseId:D}/";
        var cursor = "";
        var events = new List<AuditEvent>();
        var seen = new HashSet<Guid>();
        for (var page = 0; page < 8; page++)
        {
            var listing = await ReadAsync<FilerListing>(
                "ArchiveFiler",
                $"{prefix}?limit=16&lastFileName={cursor}",
                false,
                ct
            );
            if (listing?.ShouldDisplayLoadMore is not { } more)
                return null;

            foreach (var entry in listing.Entries ?? [])
            {
                var path = entry?.FullPath;
                if (
                    path?.StartsWith($"/{prefix}", StringComparison.Ordinal) != true
                    || !TryEventFile(path[(prefix.Length + 1)..], out var eventId)
                    || !seen.Add(eventId)
                    || seen.Count > Limit
                )
                {
                    return null;
                }

                var item = await ReadAsync<ArchiveEntry>(
                    "ArchiveFiler",
                    $"{prefix}{eventId:D}.json",
                    false,
                    ct
                );
                if (item?.CaseId != caseId || item.EventId != eventId || item.At == default)
                    return null;

                events.Add(new AuditEvent(eventId, item.At));
            }

            if (!more)
                return events.ToArray();
            if (
                listing.LastFileName is not { } next
                || !TryEventFile(next, out _)
                || string.CompareOrdinal(next, cursor) <= 0
            )
            {
                return null;
            }

            cursor = next;
        }
        return null;
    }

    private static AuditEvent Normalize(AuditEvent entry) =>
        entry with
        {
            At = new DateTimeOffset(entry.At.UtcTicks - (entry.At.UtcTicks % 10), TimeSpan.Zero),
        };

    private static bool TryEventFile(string name, out Guid id)
    {
        id = Guid.Empty;
        return name.Length == 41
            && name.EndsWith(".json", StringComparison.Ordinal)
            && Guid.TryParseExact(name[..36], "D", out id);
    }

    private async Task<T?> ReadAsync<T>(
        string source,
        string path,
        bool internalKey,
        CancellationToken ct
    )
        where T : class
    {
        var section = configuration.GetSection("D03:Sources");
        if (
            !Uri.TryCreate(section[$"{source}Url"], UriKind.Absolute, out var origin)
            || !origin.IsLoopback
            || (origin.Scheme is not ("http" or "https"))
            || origin.AbsolutePath != "/"
            || origin.UserInfo.Length != 0
            || origin.Query.Length != 0
            || origin.Fragment.Length != 0
        )
        {
            return null;
        }

        using var request = new HttpRequestMessage(HttpMethod.Get, new Uri(origin, path));
        request.Headers.Accept.ParseAdd("application/json");
        if (internalKey)
        {
            var key = section[$"{source}Key"];
            if (string.IsNullOrWhiteSpace(key))
                return null;

            request.Headers.Add(ServiceCalls.KeyHeader, key);
        }

        try
        {
            using var response = await http.SendAsync(request, ct);
            return response.IsSuccessStatusCode
                ? await response.Content.ReadFromJsonAsync<T>(ct)
                : null;
        }
        catch (Exception error)
            when (!ct.IsCancellationRequested
                && error
                    is HttpRequestException
                        or IOException
                        or OperationCanceledException
                        or JsonException
                        or NotSupportedException
            )
        {
            return null;
        }
    }

    private sealed record Settlement(Guid CaseId, DateTimeOffset? SettledAt);

    private sealed record AuditEvent(Guid EventId, DateTimeOffset At);

    private sealed record NotificationInventory(Guid CaseId, bool Complete, AuditEvent[] Events);

    private sealed record FilerListing(
        FilerItem[]? Entries,
        bool? ShouldDisplayLoadMore,
        string? LastFileName
    );

    private sealed record FilerItem(string? FullPath);

    private sealed record ArchiveEntry(Guid CaseId, Guid EventId, DateTimeOffset At);
}
