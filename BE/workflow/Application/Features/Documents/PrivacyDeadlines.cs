using Caps.Common.Domain;

namespace Caps.Workflow.Application.Features.Documents;

/// <summary>Calculates response and completion deadlines for erasure requests.</summary>
public sealed record PrivacyDeadlines(
    DateTimeOffset AcknowledgeBy,
    DateTimeOffset CompleteBy,
    string? ExtensionReason = null
)
{
    public static PrivacyDeadlines Start(
        DateTimeOffset accepted,
        bool thirdParty,
        WorkCalendar calendar
    ) => new(calendar.AddWorkingDays(accepted, 2), accepted.AddDays(thirdParty ? 30 : 20));

    public PrivacyDeadlines Extend(int days, string reason)
    {
        if (ExtensionReason is not null || days is < 1 or > 20 || string.IsNullOrWhiteSpace(reason))
            throw new InvalidOperationException();
        return this with { CompleteBy = CompleteBy.AddDays(days), ExtensionReason = reason.Trim() };
    }
}
