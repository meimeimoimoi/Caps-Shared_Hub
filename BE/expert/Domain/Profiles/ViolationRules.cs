namespace Caps.Expert.Domain.Profiles;

/// <summary>Violation points of an expert (2026-11-20): counted over a rolling window, never reset.</summary>
public static class ViolationRules
{
    public const int WindowDays = 90;
    public const int HideAt = 6;
    public const int SuspendAt = 9;

    /// <summary>
    /// Hiding and suspending wait this long after the violation that reached the limit: a marketplace tells the
    /// seller 5 days before restricting them (Law 122/2025, article 17.2g; agreed 2026-12-19).
    /// </summary>
    public const int NoticeDays = 5;
    public const int MaxExcuses = 2;
    public const int MaxExcuseFiles = 5;

    /// <summary>The expert asks for an excuse within this many days of the violation.</summary>
    public const int RequestWithinDays = 2;

    /// <summary>
    /// When the restriction at <paramref name="limit"/> points starts, or started: NoticeDays after the violation
    /// that reached the limit. Null while the points that count stay below it.
    /// </summary>
    /// <param name="after">
    /// Only a violation after this time triggers it: points an admin already weighed when reinstating do not.
    /// </param>
    // ponytail: the 5 days run from the violation, not from when its event arrived; store a received time if the
    // broker is ever down long enough to shorten the notice
    public static DateTimeOffset? RestrictedFrom(
        IEnumerable<ExpertViolation> violations,
        int limit,
        DateTimeOffset now,
        DateTimeOffset? after = null
    )
    {
        var points = 0;
        foreach (var v in violations.Where(v => v.CountsAt(now)).OrderBy(v => v.OccurredAt))
        {
            points += v.Points;
            if (points >= limit && (after == null || v.OccurredAt > after))
            {
                return v.OccurredAt.AddDays(NoticeDays);
            }
        }
        return null;
    }

    /// <summary>
    /// Which of a case's two counts the kind belongs to (2026-12-20): what went wrong with the delivery, or with
    /// the client's complaint. The two add up; inside each only the gravest counts, so one fault is not counted twice.
    /// </summary>
    public static bool IsComplaint(string kind) => kind is "FIX_IGNORED" or "DISPUTE_UPHELD";

    /// <summary>An upheld complaint is wrong work, never force majeure (2026-12-20).</summary>
    public static bool CanExcuse(string kind) => kind != "DISPUTE_UPHELD";

    /// <summary>NO_RESPONSE 1, LATE 1, FIX_IGNORED 1, WITHDREW 2, DISPUTE_UPHELD 2, NO_DELIVERY 3 (workflow's ExpertViolationRecordedEvent kinds).</summary>
    public static short PointsOf(string kind) =>
        kind switch
        {
            "NO_RESPONSE" => 1,
            "LATE" => 1,
            "FIX_IGNORED" => 1,
            "WITHDREW" => 2,
            "DISPUTE_UPHELD" => 2,
            "NO_DELIVERY" => 3,
            _ => throw new ArgumentOutOfRangeException(
                nameof(kind),
                kind,
                "Unknown violation kind"
            ),
        };
}
