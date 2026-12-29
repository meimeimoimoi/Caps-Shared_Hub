namespace Caps.Workflow.Application.Features.Documents;

/// <summary>Retention of an unsubmitted draft using only saved edits and explicit renewals.</summary>
public sealed record DraftRetention(
    DateTimeOffset ExpiresAt,
    bool CanRenew,
    bool FirstNotice,
    bool LastNotice
)
{
    public static DraftRetention Evaluate(
        DateTimeOffset now,
        DateTimeOffset created,
        DateTimeOffset saved,
        DateTimeOffset? renewed,
        int days,
        int first,
        int last,
        bool enabled,
        DateTimeOffset? startsAt = null
    )
    {
        if (
            created > saved
            || saved > now
            || renewed > now
            || days is < 30 or > 365
            || first >= days
            || last >= first
            || last < 1
            || first > 30
            || first < 7
            || last > 7
        )
        {
            throw new InvalidOperationException();
        }
        var until = RetentionTransition.Due(
            created,
            renewed > saved ? renewed.Value : saved,
            startsAt,
            days
        );
        return new(
            until,
            enabled && until > now,
            now >= until.AddDays(-first) && now < until,
            now >= until.AddDays(-last) && now < until
        );
    }
}
