namespace Caps.Workflow.Application.Features.Documents;

/// <summary>Retention reviews use separate anchors and never extend the contractual download period.</summary>
public sealed record ArchiveWindow(
    DateTimeOffset? Working,
    DateTimeOffset? Download,
    DateTimeOffset? Official,
    DateTimeOffset? Evidence
)
{
    public static ArchiveWindow Evaluate(
        DateTimeOffset? closedAt,
        DateTimeOffset? settledAt,
        int workingDays,
        int officialYears,
        int evidenceYears
    ) =>
        new(
            closedAt?.AddDays(workingDays),
            settledAt?.AddYears(5),
            settledAt?.AddYears(Math.Max(5, officialYears)),
            settledAt?.AddYears(Math.Max(5, evidenceYears))
        );

    public static bool CanDownload(DateTimeOffset? settledAt, DateTimeOffset now) =>
        settledAt is { } settled && settled <= now && now < settled.AddYears(5);
}
