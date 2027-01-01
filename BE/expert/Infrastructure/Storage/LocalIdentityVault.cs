using System.Text.Json;
using Caps.Common.Application;
using Caps.Common.Domain;
using Caps.Common.Security;
using Caps.Expert.Application.Abstractions;
using Caps.Expert.Domain;
using Caps.Expert.Domain.Applications;
using Caps.Expert.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using static Caps.Expert.Domain.Applications.EvidenceRetention;

namespace Caps.Expert.Infrastructure.Storage;

/// <summary>Single-process encrypted fixture vault. No file names, OCR or raw image data enter Expert tables.</summary>
public sealed class LocalIdentityVault(
    ExpertDbContext db,
    IExpertPolicyProvider policies,
    LocalFixturePolicy settings,
    ExpertEvidenceProtection protection,
    IOptions<StorageOptions> options,
    TimeProvider clock,
    IRealtimeNotifier? realtime = null
) : ILocalIdentityVault
{
    private Task NotifyAsync() =>
        realtime?.ChangedAsync(
            "expert.identity",
            [],
            [Permission.ExpertApprove],
            CancellationToken.None
        ) ?? Task.CompletedTask;

    private static readonly SemaphoreSlim Gate = new(1, 1);
    private const string Area = "fix06-identity";
    private string Folder =>
        Directory.CreateDirectory(Path.Combine(settings.Folder, Area)).FullName;

    private sealed record Access(Guid Actor, DateTimeOffset At, string Action, Guid? Case = null);

    private sealed record Proof(
        Guid Application,
        string Kind,
        Guid Version,
        DateTimeOffset Uploaded,
        byte[]? Sealed,
        DateTimeOffset? Removed = null,
        string? Reason = null,
        Guid? Reviewer = null,
        DateTimeOffset? LastViewed = null,
        Guid[]? Holds = null,
        Access[]? History = null,
        DateTimeOffset? ResponseEnd = null,
        DateTimeOffset? DecisionAnchor = null,
        string? DecisionStatus = null,
        string? Stage = null,
        DateTimeOffset? ReviewAt = null
    );

    private Proof Log(Proof proof, Guid actor, string action, Guid? dispute = null) =>
        proof with
        {
            History = [.. proof.History ?? [], new(actor, clock.GetUtcNow(), action, dispute)],
        };

    private static string Key(Guid app, string kind, Guid version) => $"{app:N}/{kind}/{version:N}";

    private string FileFor(Guid app, string kind)
    {
        if (kind is not (Front or Back or Passport) || app == Guid.Empty)
            throw ExpertErrors.EvidenceNotFound();
        return Path.Combine(Folder, $"{app:N}-{kind}.json");
    }

    private void Save(Proof proof)
    {
        var name = FileFor(proof.Application, proof.Kind);
        using (
            var file = new FileStream(
                name + ".next",
                FileMode.Create,
                FileAccess.Write,
                FileShare.None
            )
        )
        {
            JsonSerializer.Serialize(file, proof);
            file.Flush(true);
        }
        File.Move(name + ".next", name, true);
    }

    private Proof Read(Guid app, string kind)
    {
        var path = FileFor(app, kind);
        if (!File.Exists(path))
            throw ExpertErrors.EvidenceNotFound();
        var row = JsonSerializer.Deserialize<Proof>(File.ReadAllBytes(path));
        return row is not null && row.Application == app && row.Kind == kind
            ? row
            : throw ExpertErrors.EvidenceNotFound();
    }

    private void Erase(Proof proof, string reason, Guid? reviewer = null)
    {
        if (proof.Holds is { Length: > 0 })
            throw CommonErrors.Forbidden();
        if (proof.Sealed is null)
            return;
        var receipt = proof with
        {
            Sealed = null,
            Removed = clock.GetUtcNow(),
            Reason = reason,
            Reviewer = reviewer ?? proof.Reviewer,
        };
        Save(receipt);
        if (Read(proof.Application, proof.Kind).Sealed != null)
            throw new IOException("Identity cleanup could not be verified.");
        File.WriteAllBytes(
            Path.Combine(Folder, $"{proof.Version:N}.receipt"),
            JsonSerializer.SerializeToUtf8Bytes(receipt)
        );
    }

    private async Task<ExpertApplication> Load(Guid id, CancellationToken ct) =>
        await db
            .ExpertApplications.AsNoTracking()
            .Include(a => a.ExpertProfile)
            .Include(a => a.Events.Where(e => e.ToStatus == ExpertApplicationStatus.Submitted))
            .SingleOrDefaultAsync(a => a.Id == id, ct)
        ?? throw ExpertErrors.ApplicationNotFound();

    private static void Owner(ExpertApplication app, Guid owner)
    {
        if (
            app.ExpertProfile.UserId != owner
            || app.Status != ExpertApplicationStatus.Draft
            || app.SubmittedAt != null
        )
        {
            throw ExpertErrors.ApplicationNotFound();
        }
    }

    private async Task Reviewer(ExpertApplication app, Guid actor, CancellationToken ct)
    {
        if (
            app.ExpertProfile.UserId == actor
            || app.Status != ExpertApplicationStatus.Submitted
            || app.SubmittedAt == null
        )
        {
            throw ExpertErrors.ApplicationNotFound();
        }
        var claim = await policies.GetReviewClaimAsync(ct);
        app.EnsureClaimedBy(actor, clock.GetUtcNow(), claim.Hold);
    }

    private bool Due(Proof row, ExpertApplication app)
    {
        var expiry = row.Uploaded.AddHours(settings.Require("identity", 24, 1, 24, row.Uploaded));
        var first =
            app.Events.Where(e => e.CreatedAt >= row.Uploaded)
                .Min(e => (DateTimeOffset?)e.CreatedAt)
            ?? app.SubmittedAt;
        return (first ?? clock.GetUtcNow()) >= expiry
            || app.Status is ExpertApplicationStatus.Eligible or ExpertApplicationStatus.Approved
            || (
                row.DecisionStatus == app.Status
                && row.DecisionAnchor == app.UpdatedAt
                && row.ResponseEnd <= clock.GetUtcNow()
            );
    }

    public async Task<Guid> UploadAsync(
        Guid application,
        Guid owner,
        string kind,
        byte[] image,
        CancellationToken ct
    )
    {
        var path = FileFor(application, kind);
        Owner(await Load(application, ct), owner);
        if (image.Length is 0 or > 5242880 || FileSignature.Detect(image) != FileSignature.Png)
            throw ExpertErrors.EvidenceInvalidType();
        using var scan = new StoredFileScan(options.Value.LocalFileScanPort ?? 0);
        await scan.ScanAsync(image, ct);
        await Gate.WaitAsync(ct);
        try
        {
            Owner(await Load(application, ct), owner);
            var version = Guid.NewGuid();
            var encrypted = protection.Protect(Area, Key(application, kind, version), image);
            if (File.Exists(path))
            {
                Erase(Read(application, kind), "replaced");
            }
            Save(new(application, kind, version, clock.GetUtcNow(), encrypted));
            await NotifyAsync();
            return version;
        }
        finally
        {
            Gate.Release();
        }
    }

    public async Task<(Stream Image, Guid Version, int IdleMinutes)> PreviewAsync(
        Guid application,
        Guid actor,
        string kind,
        bool reviewer,
        CancellationToken ct
    )
    {
        await Gate.WaitAsync(ct);
        try
        {
            var app = await Load(application, ct);
            if (reviewer)
                await Reviewer(app, actor, ct);
            else
                Owner(app, actor);
            var row = Read(application, kind);
            if (row.Sealed is not { } data || Due(row, app))
                throw ExpertErrors.EvidenceNotFound();
            var audit = row with
            {
                LastViewed = clock.GetUtcNow(),
                Reviewer = reviewer ? actor : null,
            };
            await using var input = new MemoryStream(data, false);
            var image = await protection.OpenAsync(
                Area,
                Key(application, kind, row.Version),
                ExpertEvidenceProtection.FormatVersion,
                data.Length,
                input,
                ct
            );
            try
            {
                var minutes = settings.Require("viewer", 5, 1, 10);
                Save(Log(audit, actor, reviewer ? "review-open" : "draft-open"));
                return (image, row.Version, minutes);
            }
            catch
            {
                await image.DisposeAsync();
                throw;
            }
        }
        finally
        {
            Gate.Release();
        }
    }

    public async Task WithdrawAsync(Guid application, Guid owner, string kind, CancellationToken ct)
    {
        await Gate.WaitAsync(ct);
        try
        {
            Owner(await Load(application, ct), owner);
            Erase(Read(application, kind), "withdrawn");
            await NotifyAsync();
        }
        finally
        {
            Gate.Release();
        }
    }

    public async Task VerifyAsync(
        Guid application,
        Guid reviewer,
        string kind,
        Guid version,
        CancellationToken ct
    )
    {
        await Gate.WaitAsync(ct);
        try
        {
            var app = await Load(application, ct);
            await Reviewer(app, reviewer, ct);
            var proof = Read(application, kind);
            if (
                proof.Version != version
                || proof.Reviewer != reviewer
                || proof.LastViewed is not { } viewed
                || viewed < app.ClaimedAt
                || viewed.AddMinutes(settings.Require("viewer", 5, 1, 10)) <= clock.GetUtcNow()
                || Due(proof, app)
            )
            {
                throw CommonErrors.Forbidden();
            }
            Erase(Log(proof, reviewer, "verified"), "verified", reviewer);
            await NotifyAsync();
        }
        finally
        {
            Gate.Release();
        }
    }

    public async Task HoldAsync(
        Guid application,
        Guid reviewer,
        string kind,
        Guid version,
        Guid dispute,
        bool release,
        CancellationToken ct
    )
    {
        if (dispute == Guid.Empty)
            throw CommonErrors.Forbidden();
        await Gate.WaitAsync(ct);
        try
        {
            var app = await Load(application, ct);
            var proof = Read(application, kind);
            if (proof.Sealed is null || proof.Version != version)
                throw ExpertErrors.EvidenceNotFound();
            var holds = proof.Holds?.ToHashSet() ?? [];
            if (release)
            {
                var placed = proof.History?.LastOrDefault(e =>
                    e.Case == dispute && e.Action == "hold"
                );
                if (
                    reviewer == Guid.Empty
                    || reviewer == app.ExpertProfile.UserId
                    || placed is null
                    || placed.Actor == reviewer
                )
                {
                    throw CommonErrors.Forbidden();
                }
                if (!holds.Remove(dispute))
                    throw CommonErrors.NotFound();
            }
            else
            {
                await Reviewer(app, reviewer, ct);
                if (!holds.Add(dispute))
                    return;
            }
            var changed = Log(proof, reviewer, release ? "release" : "hold", dispute) with
            {
                Holds = holds.ToArray(),
            };
            Save(changed);
            if (holds.Count == 0 && Due(changed, app))
                Erase(changed, "hold-ended");
            await NotifyAsync();
        }
        finally
        {
            Gate.Release();
        }
    }

    private static bool NeedsResponse(ExpertApplication app) =>
        app.Status
            is ExpertApplicationStatus.NeedMoreInformation
                or ExpertApplicationStatus.NotEligible
                or ExpertApplicationStatus.Rejected;

    private static bool Independent(ExpertApplication app, Proof row, Guid actor) =>
        actor != Guid.Empty
        && actor != app.ExpertProfile.UserId
        && actor != row.Reviewer
        && actor != app.ClaimedByUserId
        && row.History?.Any(e => e.Actor == actor && e.Action == "review-open") != true;

    private (string Stage, DateTimeOffset Deadline) Pending(DateTimeOffset submitted)
    {
        var now = clock.GetUtcNow();
        var notice = submitted.AddDays(settings.Require("pending", 7, 1, 14, submitted));
        var review = submitted.AddDays(settings.Require("backlog", 30, 7, 30, submitted));
        var stage =
            now >= review ? "review-required"
            : now >= notice ? "pending-warning"
            : "pending";
        return (stage, review);
    }

    public async Task<IReadOnlyList<IdentityReviewItem>> ReviewQueueAsync(
        Guid actor,
        CancellationToken ct
    )
    {
        if (actor == Guid.Empty)
            throw CommonErrors.Forbidden();
        var items = new List<IdentityReviewItem>();
        await Gate.WaitAsync(ct);
        try
        {
            foreach (var file in Directory.EnumerateFiles(Folder, "*.json"))
            {
                ct.ThrowIfCancellationRequested();
                var row =
                    JsonSerializer.Deserialize<Proof>(await File.ReadAllBytesAsync(file, ct))
                    ?? throw new InvalidDataException();
                if (row.Sealed is null || FileFor(row.Application, row.Kind) != file)
                    continue;
                var app = await Load(row.Application, ct);
                if (actor == app.ExpertProfile.UserId)
                    continue;
                var held = row.Holds is { Length: > 0 };
                if (NeedsResponse(app))
                {
                    var bound =
                        row.DecisionAnchor == app.UpdatedAt && row.DecisionStatus == app.Status;
                    var stage =
                        !bound ? "response-required"
                        : Due(row, app) ? "response-ended"
                        : "awaiting-response";
                    items.Add(
                        new(
                            row.Application,
                            row.Kind,
                            row.Version,
                            stage,
                            app.UpdatedAt,
                            bound ? row.ResponseEnd : null,
                            held,
                            !bound && Independent(app, row, actor)
                        )
                    );
                }
                else if (
                    app.Status == ExpertApplicationStatus.Submitted
                    && app.SubmittedAt is { } submitted
                )
                {
                    var (stage, deadline) = Pending(submitted);
                    if (stage != "pending" || held)
                    {
                        items.Add(
                            new(
                                row.Application,
                                row.Kind,
                                row.Version,
                                stage,
                                submitted,
                                deadline,
                                held,
                                false
                            )
                        );
                    }
                }
            }
        }
        finally
        {
            Gate.Release();
        }
        return items.OrderBy(i => i.Deadline).ThenBy(i => i.Anchor).ToArray();
    }

    public async Task RecordResponseAsync(
        Guid application,
        Guid actor,
        string kind,
        Guid version,
        DateTimeOffset decisionAt,
        DateTimeOffset responseEnd,
        CancellationToken ct
    )
    {
        await Gate.WaitAsync(ct);
        try
        {
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT id FROM expert.expert_application WHERE id={application} FOR UPDATE",
                ct
            );
            var app = await Load(application, ct);
            var proof = Read(application, kind);
            if (
                !Independent(app, proof, actor)
                || !NeedsResponse(app)
                || app.UpdatedAt != decisionAt
                || decisionAt > clock.GetUtcNow()
                || responseEnd < decisionAt
                || proof.Version != version
                || proof.Sealed is null
                || (proof.DecisionAnchor == decisionAt && proof.DecisionStatus == app.Status)
            )
            {
                throw CommonErrors.Forbidden();
            }
            var changed = Log(proof, actor, "response-recorded") with
            {
                DecisionAnchor = decisionAt,
                DecisionStatus = app.Status,
                ResponseEnd = responseEnd,
                Stage = "awaiting-response",
                ReviewAt = responseEnd,
            };
            Save(changed);
            if (changed.Holds is not { Length: > 0 } && Due(changed, app))
                Erase(changed, "response-ended");
            await transaction.CommitAsync(ct);
            await NotifyAsync();
        }
        finally
        {
            Gate.Release();
        }
    }

    public async Task SweepAsync(CancellationToken ct)
    {
        await Gate.WaitAsync(ct);
        try
        {
            foreach (var file in Directory.EnumerateFiles(Folder, "*.json"))
            {
                var row =
                    JsonSerializer.Deserialize<Proof>(await File.ReadAllBytesAsync(file, ct))
                    ?? throw new InvalidDataException();
                if (
                    row.Holds is { Length: > 0 }
                    || row.Sealed == null
                    || FileFor(row.Application, row.Kind) != file
                )
                {
                    continue;
                }
                var changedQueue = false;
                await using var tx = await db.Database.BeginTransactionAsync(ct);
                await db.Database.ExecuteSqlInterpolatedAsync(
                    $"SELECT id FROM expert.expert_application WHERE id={row.Application} FOR UPDATE",
                    ct
                );
                var app = await Load(row.Application, ct);
                if (Due(row, app))
                {
                    Erase(row, "purpose-ended");
                    await tx.CommitAsync(ct);
                    await NotifyAsync();
                    continue;
                }
                if (
                    app.Status == ExpertApplicationStatus.Submitted
                    && app.SubmittedAt is { } submitted
                )
                {
                    var (stage, review) = Pending(submitted);
                    if (row.Stage != stage || row.ReviewAt != review)
                    {
                        Save(row with { Stage = stage, ReviewAt = review });
                        changedQueue = true;
                    }
                }
                else if (NeedsResponse(app))
                {
                    if (row.DecisionAnchor != app.UpdatedAt || row.DecisionStatus != app.Status)
                    {
                        Save(row with { Stage = "response-required", ReviewAt = null });
                        changedQueue = true;
                    }
                }
                await tx.CommitAsync(ct);
                if (changedQueue)
                    await NotifyAsync();
            }
        }
        finally
        {
            Gate.Release();
        }
    }
}
