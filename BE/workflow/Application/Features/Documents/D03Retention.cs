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
        OfficialAssessment,
        OfficialDispute,
        UnsubmittedIdentity,
        ExpertDraft,
        WithdrawnExpertEvidence,
        ApprovedCv,
        FailedPayment,
        ClosedChatReport,
        TemporaryFile,
    }

    /// <summary>Supplies the classification and date anchors for one retention rule.</summary>
    public sealed record Basis(Kind Kind, DateTimeOffset? AnchorAt, DateTimeOffset? OtherAnchorAt)
    {
        public DateTimeOffset? CreatedAt { get; init; }
    }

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
        bool held,
        Func<string, DateTimeOffset?, int>? setting = null,
        DateTimeOffset? startsAt = null
    )
    {
        if (held)
            return new Preview(Status.OnHold, null);
        if (!restrictionsCleared || bases.Count == 0)
            return new Preview(Status.NeedsEvidence, null);

        DateTimeOffset? latest = null;
        foreach (var basis in bases)
        {
            int Value(string key, int fallback) =>
                setting?.Invoke(key, basis.CreatedAt ?? DateTimeOffset.MinValue) ?? fallback;
            if (
                startsAt.HasValue
                && basis.Kind is Kind.Draft or Kind.ChatHistory
                && !basis.CreatedAt.HasValue
            )
            {
                return new Preview(Status.NeedsEvidence, null);
            }
            if (basis.CreatedAt > basis.AnchorAt)
                return new Preview(Status.NeedsEvidence, null);
            if (basis.AnchorAt is not { } start || start > now)
                return new Preview(Status.NeedsEvidence, null);
            // Dispute records count from the later of the settlement and the dispute's end
            if (basis.Kind is Kind.DisputeEvidence or Kind.OfficialDispute or Kind.DisputeAudit)
            {
                if (basis.OtherAnchorAt is not { } other)
                    return new Preview(Status.NeedsEvidence, null);
                if (other > now)
                    return new Preview(Status.NeedsEvidence, null);
                if (other > start)
                    start = other;
            }
            if (start.Year >= DateTimeOffset.MaxValue.Year - 10)
                return new Preview(Status.NeedsEvidence, null);

            start = start.ToOffset(TimeSpan.FromHours(7));
            var until = basis.Kind switch
            {
                Kind.Draft => RetentionTransition.Due(
                    basis.CreatedAt ?? start,
                    start,
                    startsAt,
                    Value("draft", 90)
                ),
                Kind.AssessmentFile => start.AddDays(Value("working", 180)),
                Kind.OfficialAssessment => start.AddYears(
                    Math.Max(
                        ArchiveWindow.MinimumYears,
                        Value("official", ArchiveWindow.MinimumYears)
                    )
                ),
                Kind.OfficialDispute => start.AddYears(
                    Math.Max(
                        ArchiveWindow.MinimumYears,
                        Value("evidence", ArchiveWindow.MinimumYears)
                    )
                ),
                Kind.DisputeEvidence => start.AddDays(Value("secondary", 180)),
                Kind.UnsubmittedIdentity => start.AddHours(Value("identity", 24)),
                Kind.Identity or Kind.Checkout => start,
                Kind.ExpertDraft => start.AddDays(Value("application", 90)),
                Kind.RejectedOrWithdrawnExpertEvidence => start.AddDays(Value("rejected", 90)),
                Kind.WithdrawnExpertEvidence => start.AddDays(Value("withdrawn", 30)),
                Kind.ApprovedCv => start.AddDays(Value("cv", 180)),
                Kind.InactiveExpertEvidence => start.AddDays(Value("certificate", 180)),
                Kind.ChatHistory => RetentionTransition.Due(
                    basis.CreatedAt ?? start,
                    start,
                    startsAt,
                    Value("history", 90)
                ),
                Kind.ClosedChatReport => start.AddDays(90),
                Kind.ChatTemporary => start.AddMinutes(Value("temporary", 60)),
                Kind.TemporaryFile
                    when basis.OtherAnchorAt is { } last && last >= start && last <= now => new[]
                {
                    start.AddHours(Value("absolute", 4)),
                    last.AddMinutes(Value("idle", 60)),
                }.Min(),
                Kind.FailedPayment => start.AddDays(Value("failed", 90)),
                // The caller supplies the verified closing date of the fiscal year.
                Kind.BillingManagement or Kind.BillingAccounting => new DateTimeOffset(
                    start.Date,
                    start.Offset
                )
                    .AddYears(basis.Kind == Kind.BillingAccounting ? 10 : 5)
                    .AddDays(1),
                Kind.DisputeAudit => ArchiveWindow.EvidenceUntil(
                    basis.AnchorAt,
                    basis.OtherAnchorAt
                ),
                Kind.PolicyAudit => start.AddYears(10),
                Kind.OperationalLog => start.AddDays(Value("log", 30)),
                Kind.SecurityAudit or Kind.ErasureReceipt => start.AddMonths(12),
                Kind.RecoveryBackup => start.AddDays(Value("backup", 14)),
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
