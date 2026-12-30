namespace Caps.Workflow.Application.Features.Documents;

/// <summary>FIX-06 01/05 transition: content older than the policy start counts from the start, never from before it.</summary>
public static class RetentionTransition
{
    /// <summary>The full window old content gets from the start, even if the policy is later shortened.</summary>
    public const int Days = 90;

    public static DateTimeOffset Due(
        DateTimeOffset created,
        DateTimeOffset last,
        DateTimeOffset? startsAt,
        int days
    )
    {
        var ordinary = last.AddDays(days);
        if (startsAt is not { } start || created >= start)
            return ordinary;

        // Eligibility follows the original record even after a save, renewal or user message.
        var floor = start.AddDays(Math.Max(days, Days));
        return ordinary > floor ? ordinary : floor;
    }
}
