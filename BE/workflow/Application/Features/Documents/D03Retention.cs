using System.Text.Json.Serialization;

namespace Caps.Workflow.Application.Features.Documents;

/// <summary>Read-only evaluation of the approved local retention rules.</summary>
public static class D03Retention
{
    /// <summary>Classifies the data or evidence that is subject to a retention rule.</summary>
    [JsonConverter(typeof(JsonStringEnumConverter<Kind>))]
    public enum Kind
    {
        Draft,
        AssessmentFile,
        DisputeEvidence,
        BillingManagement,
        BillingAccounting,
        Checkout,
        Identity,
        RejectedOrWithdrawnExpertEvidence,
        InactiveExpertEvidence,
        ChatTemporary,
        ChatHistory,
        OperationalLog,
        SecurityAudit,
        DisputeAudit,
        PolicyAudit,
        ErasureReceipt,
        RecoveryBackup,
    }

    /// <summary>Supplies the classification and date anchors for one retention rule.</summary>
    public sealed record Basis(Kind Kind, DateTimeOffset? AnchorAt, DateTimeOffset? OtherAnchorAt);

    /// <summary>Indicates whether a record can be considered for retention review.</summary>
    public enum Status
    {
        NeedsEvidence,
        OnHold,
        Retained,
        DueForReview,
    }

    /// <summary>Reports the retention decision and the latest applicable retain-until date.</summary>
    public sealed record Preview(Status Status, DateTimeOffset? RetainUntil);

    public static Preview Evaluate(
        IReadOnlyList<Basis> bases,
        DateTimeOffset now,
        bool restrictionsCleared,
        bool held
    )
    {
        if (held)
            return new Preview(Status.OnHold, null);
        if (!restrictionsCleared || bases.Count == 0)
            return new Preview(Status.NeedsEvidence, null);

        DateTimeOffset? latest = null;
        foreach (var basis in bases)
        {
            if (basis.AnchorAt is not { } start || start > now)
                return new Preview(Status.NeedsEvidence, null);
            if (basis.Kind is Kind.DisputeEvidence or Kind.Identity)
            {
                if (basis.OtherAnchorAt is not { } other)
                    return new Preview(Status.NeedsEvidence, null);
                if (other > start)
                    start = other;
            }
            if (start.Year > DateTimeOffset.MaxValue.Year - 10)
                return new Preview(Status.NeedsEvidence, null);

            start = start.ToOffset(TimeSpan.FromHours(7));
            var until = basis.Kind switch
            {
                Kind.Draft or Kind.RejectedOrWithdrawnExpertEvidence or Kind.ChatHistory =>
                    start.AddDays(90),
                Kind.AssessmentFile or Kind.DisputeEvidence or Kind.InactiveExpertEvidence =>
                    start.AddDays(180),
                Kind.BillingManagement or Kind.DisputeAudit => start.AddYears(5),
                Kind.BillingAccounting or Kind.PolicyAudit => start.AddYears(10),
                Kind.Checkout or Kind.Identity or Kind.OperationalLog => start.AddDays(30),
                Kind.ChatTemporary => start.AddHours(1),
                Kind.SecurityAudit or Kind.ErasureReceipt => start.AddMonths(12),
                Kind.RecoveryBackup => start.AddDays(14),
                _ => (DateTimeOffset?)null,
            };
            if (until is null)
                return new Preview(Status.NeedsEvidence, null);
            if (latest is null || until > latest)
                latest = until;
        }
        return new Preview(latest <= now ? Status.DueForReview : Status.Retained, latest);
    }
}
