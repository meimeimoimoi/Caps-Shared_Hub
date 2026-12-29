namespace Caps.Workflow.Application.Features.Documents;

/// <summary>Retention reviews use separate anchors and never extend the contractual download period.</summary>
public sealed record ArchiveWindow(
    DateTimeOffset? Working,
    DateTimeOffset? Download,
    DateTimeOffset? Official,
    DateTimeOffset? Evidence
)
{
    /// <summary>FIX-06 02/03: official records and evidence are kept at least this long; downloads stay 5 years.</summary>
    public const int MinimumYears = 10;

    /// <summary>The review dates of one closed case.</summary>
    /// <param name="disputeEndedAt">When the case's last dispute closed; evidence counts from the later of this
    /// and the settlement, and stays unknown without it.</param>
    public static ArchiveWindow Evaluate(
        DateTimeOffset? closedAt,
        DateTimeOffset? settledAt,
        DateTimeOffset? disputeEndedAt,
        int workingDays,
        int officialYears,
        int evidenceYears
    ) =>
        new(
            closedAt?.AddDays(workingDays),
            settledAt?.AddYears(5),
            settledAt?.AddYears(Math.Max(MinimumYears, officialYears)),
            EvidenceUntil(settledAt, disputeEndedAt, evidenceYears)
        );

    public static DateTimeOffset? EvidenceUntil(
        DateTimeOffset? settledAt,
        DateTimeOffset? disputeEndedAt,
        int evidenceYears = MinimumYears
    ) =>
        settledAt is { } settled && disputeEndedAt is { } ended
            ? (ended > settled ? ended : settled)
                .ToUniversalTime()
                .AddYears(Math.Max(MinimumYears, evidenceYears))
            : null;

    /// <summary>The last closure of a case's disputes; null when there is none or one is still open.</summary>
    public static DateTimeOffset? LastClosure(IReadOnlyCollection<DateTimeOffset?> closures) =>
        closures.Count > 0 && closures.All(c => c.HasValue) ? closures.Max() : null;

    public static bool CanDownload(DateTimeOffset? settledAt, DateTimeOffset now) =>
        settledAt is { } settled && settled <= now && now < settled.AddYears(5);
}
