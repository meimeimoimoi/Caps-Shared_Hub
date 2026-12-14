namespace Caps.Expert.Domain.Portal;

/// <summary>What the recommended order looks at for one listed expert.</summary>
public sealed record RankFacts(
    Guid ExpertId,
    bool HasFreeSlot,
    int ViolationPoints,
    decimal RatingAvg,
    int RatingCount,
    DateTimeOffset? ListedSince
);

/// <summary>Recommended marketplace order (07 section 10A.1). Published to clients: keep the criteria text in sync.</summary>
public static class MarketplaceRanking
{
    public const int NewForDays = 90;
    public const int NewUnderRatings = 5;
    public const int PriorRatings = 5;

    // Every expert starts as if they had 5 ratings of 3 stars (fixed, not the platform mean)
    public const decimal PriorStars = 3m;

    // Reserved positions for new experts, used in this order: 3, then 6, then 9 of every 10
    private static readonly int[] NewSlots = [2, 5, 8];

    public static bool IsNew(RankFacts f, DateTimeOffset now) =>
        f.RatingCount < NewUnderRatings && f.ListedSince > now.AddDays(-NewForDays);

    public static IReadOnlyList<T> Order<T>(
        IReadOnlyList<T> items,
        Func<T, RankFacts> factsOf,
        DateTimeOffset now
    )
    {
        var all = items.Select(x => (Item: x, F: factsOf(x))).ToArray();
        var day = DateOnly.FromDateTime(now.UtcDateTime).DayNumber;

        var ranked = all.OrderBy(x => x.F.ViolationPoints)
            // Bayesian average: few ratings are pulled toward PriorStars
            .ThenByDescending(x =>
                ((PriorRatings * PriorStars) + (x.F.RatingAvg * x.F.RatingCount))
                / (PriorRatings + x.F.RatingCount)
            )
            // ponytail: HashCode is seeded per process, so the daily shuffle also changes on restart; fine for one instance
            .ThenBy(x => HashCode.Combine(x.F.ExpertId, day))
            .ToArray();

        // New experts get reserved slots among those taking work; full experts stay last
        var free = ranked.Where(x => x.F.HasFreeSlot).ToArray();
        // Round-robin, not random: the first-page window moves by the reserved count each day,
        // so every new expert reaches page one within ceil(n / slots) days, even when many are approved at once.
        // ponytail: the window jumps when n changes (approvals, expiries); keep a per-expert last-shown date if that matters
        var newOnes = free.Where(x => IsNew(x.F, now)).OrderBy(x => x.F.ExpertId).ToArray();
        // Reserved slots follow the new experts' share of those taking work: at least 1, at most 3 per 10
        var slots =
            newOnes.Length == 0
                ? 0
                : Math.Clamp(
                    (int)
                        Math.Round(
                            10.0 * newOnes.Length / free.Length,
                            MidpointRounding.AwayFromZero
                        ),
                    1,
                    NewSlots.Length
                );
        var reserved = NewSlots[..slots];
        var shift = newOnes.Length == 0 ? 0 : day * slots % newOnes.Length;
        var fresh = new Queue<T>(
            newOnes
                .Skip(shift)
                .Concat(newOnes.Take(shift))
                .OrderBy(x => x.F.ViolationPoints)
                .Select(x => x.Item)
        );
        var rest = new Queue<T>(free.Where(x => !IsNew(x.F, now)).Select(x => x.Item));
        var result = new List<T>(items.Count);
        while (fresh.Count + rest.Count > 0)
        {
            var newSlot = reserved.Contains(result.Count % 10);
            result.Add(
                (newSlot && fresh.Count > 0) || rest.Count == 0 ? fresh.Dequeue() : rest.Dequeue()
            );
        }
        result.AddRange(ranked.Where(x => !x.F.HasFreeSlot).Select(x => x.Item));
        return result;
    }
}
