using System.Text.Json;
using Caps.Common.Application;
using Caps.Workflow.Application.Abstractions.Documents;
using static Caps.Workflow.Application.Features.Documents.PrivacyPolicy;

namespace Caps.Workflow.Infrastructure.Persistence;

/// <summary>Single-host fixture journal. Never registered outside an explicitly enabled development host.</summary>
public sealed class LocalPrivacyJournal(
    PolicyHistory history,
    Guid[] editors,
    Guid[] approvers,
    TimeProvider clock,
    Guid[]? operators = null,
    LocalFixturePolicy? distribution = null
) : ILocalPrivacyJournal
{
    private readonly object gate = new();

    private int observedRevision;
    private readonly Dictionary<
        Guid,
        (Proposal Input, Impact Counts, DateTimeOffset Expires)
    > previews = [];

    private List<Change> Read()
    {
        var stored = history.Load();
        if (stored is null)
        {
            if (observedRevision > 0)
                throw new InvalidDataException("Previously used policy history is missing.");
            return [];
        }
        var rows =
            JsonSerializer.Deserialize<List<Change>>(stored) ?? throw new InvalidDataException();
        if (
            rows.Any(c =>
                c?.Input == null
                || c.Author == Guid.Empty
                || (c.Reviewer == c.Author && c.Rejected)
                || c.Reviewer == Guid.Empty
                || c.Reviewer.HasValue != c.ReviewedAt.HasValue
                || (c.Rejected && !c.Reviewer.HasValue)
                || (
                    !c.Rejected
                    && c.ReviewedAt is { } reviewed
                    && c.Input.EffectiveAt < reviewed.AddDays(NoticeDays)
                )
                || !Rules.Any(r =>
                    r.Key == c.Input.Key && c.Input.Value >= r.Minimum && c.Input.Value <= r.Maximum
                )
            )
            || Revision(rows) < observedRevision
        )
        {
            throw new InvalidDataException("Invalid policy history.");
        }
        observedRevision = Revision(rows);
        return rows;
    }

    private void Save(List<Change> rows)
    {
        history.Save(JsonSerializer.SerializeToUtf8Bytes(rows));
        observedRevision = Revision(rows);
        Publish(rows);
    }

    private void Publish(List<Change> rows) =>
        distribution?.Publish(
            rows.Where(r => r.Reviewer != null && !r.Rejected)
                .Select(r => new LocalFixturePolicy.Setting(
                    r.Input.Key,
                    r.Input.Value,
                    r.Input.EffectiveAt,
                    r.Input.Retroactive
                ))
        );

    public void RefreshDistribution()
    {
        lock (gate)
        {
            var rows = Read();
            if (
                distribution != null
                && rows.Count == 0
                && distribution.IsAvailable()
                && distribution.RequireSnapshot().Length != 0
            )
            {
                throw new InvalidDataException(
                    "Cannot reset a distributed policy without its original history."
                );
            }
            Publish(rows);
        }
    }

    public int ReadSetting(string key, DateTimeOffset? created)
    {
        lock (gate)
            return Value(Read(), key, clock.GetUtcNow(), created);
    }

    public bool CanOperate(Guid actor) => operators?.Contains(actor) == true;

    public object Snapshot(Guid actor)
    {
        // Proposals and decisions are visible only to the assigned fixture staff.
        if (!editors.Contains(actor) && !approvers.Contains(actor) && !CanOperate(actor))
            throw CommonErrors.NotFound();
        lock (gate)
        {
            var rows = Read();
            var now = clock.GetUtcNow();
            return new
            {
                Version = Revision(rows),
                CanOperate = CanOperate(actor),
                CanEdit = editors.Contains(actor),
                CanApprove = approvers.Contains(actor),
                Actor = actor,
                Rules = Rules
                    .Where(r => Shown.Contains(r.Key))
                    .Select(r =>
                    {
                        // Count published revisions of this setting separately from the journal lock version.
                        var published = rows.Where(c =>
                                c.Input.Key == r.Key
                                && c.Reviewer.HasValue
                                && !c.Rejected
                                && c.Input.EffectiveAt <= now
                            )
                            .ToArray();
                        var active = published.LastOrDefault();
                        return new
                        {
                            Rule = r,
                            Current = active?.Input.Value ?? r.DefaultValue,
                            PublishedVersion = published.Length,
                            EffectiveAt = active?.Input.EffectiveAt,
                            UpdatedBy = active?.Author,
                            ApprovedBy = active?.Reviewer,
                        };
                    })
                    .ToArray(),
                Changes = rows.AsEnumerable().Reverse().ToArray(),
                Warnings = Warnings(rows, approvers, now),
            };
        }
    }

    public Impact Propose(
        Guid actor,
        Proposal input,
        bool preview,
        IReadOnlyList<Sample>? inventory = null,
        bool confirm = false
    )
    {
        if (!editors.Contains(actor))
            throw CommonErrors.NotFound();
        lock (gate)
        {
            var rows = Read();
            var now = clock.GetUtcNow();
            var change = Validate(rows, input, actor, now);
            if (input.Retroactive && inventory is null)
                throw new InvalidOperationException("A connected inventory is required.");
            var result = Preview(change, inventory ?? [], rows);
            if (preview)
            {
                previews[actor] = (input, result, now.AddMinutes(15));
            }
            else
            {
                if (
                    (confirm || input.Retroactive)
                    && (
                        !previews.TryGetValue(actor, out var viewed)
                        || viewed.Input != input
                        || viewed.Counts != result
                        || viewed.Expires <= now
                    )
                )
                {
                    throw new InvalidOperationException("Preview the current inventory first.");
                }
                if (confirm)
                    change = change with { Reviewer = actor, ReviewedAt = now };
                rows.Add(change with { Inventory = input.Retroactive ? result : null });
                Save(rows);
                previews.Remove(actor);
            }
            return result;
        }
    }

    public Announcement[] Announcements()
    {
        lock (gate)
        {
            var now = clock.GetUtcNow();
            return Read()
                .Where(c =>
                    c.Reviewer.HasValue
                    && !c.Rejected
                    && c.ReviewedAt <= now
                    && c.Input.EffectiveAt > now
                )
                .OrderBy(c => c.Input.EffectiveAt)
                .Select(c =>
                {
                    var rule = Rules.Single(r => r.Key == c.Input.Key);
                    return new Announcement(
                        c.Input.Version,
                        rule.Key,
                        rule.Label,
                        rule.Unit,
                        c.Previous,
                        c.Input.Value,
                        c.Input.Retroactive,
                        c.Input.EffectiveAt
                    );
                })
                .ToArray();
        }
    }

    public string? InventoryForReview(Guid actor, int id, int version)
    {
        if (!approvers.Contains(actor))
            throw CommonErrors.NotFound();
        lock (gate)
        {
            var rows = Read();
            var change = rows.SingleOrDefault(c => c.Input.Version == id);
            if (
                change?.Reviewer.HasValue != false
                || change.Author == actor
                || version != Revision(rows)
            )
            {
                throw new InvalidOperationException();
            }
            return change.Input.Retroactive ? change.Input.Key : null;
        }
    }

    public void Review(
        Guid actor,
        int id,
        int version,
        bool approve,
        IReadOnlyList<Sample>? inventory = null
    )
    {
        if (!approvers.Contains(actor))
            throw CommonErrors.NotFound();
        lock (gate)
        {
            var rows = Read();
            var index = rows.FindIndex(r => r.Input.Version == id);
            if (index < 0 || version != Revision(rows))
                throw new InvalidOperationException();
            var pending = rows[index];
            var decision = Decide(pending, actor, approve, clock.GetUtcNow());
            if (
                approve
                && pending.Input.Retroactive
                && (inventory is null || pending.Inventory != Preview(pending, inventory, rows))
            )
            {
                throw new InvalidOperationException("Inventory changed since the proposal.");
            }
            rows[index] = decision;
            Save(rows);
        }
    }
}
