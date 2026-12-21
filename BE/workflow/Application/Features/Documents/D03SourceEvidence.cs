namespace Caps.Workflow.Application.Features.Documents;

/// <summary>Describes the source metadata used to evaluate a local D03 request.</summary>
public static class D03SourceEvidence
{
    /// <summary>Identifies the records and retention classifications to review.</summary>
    public sealed record Selection(
        Guid? CaseId,
        Guid? ConversationId,
        Guid? AuditEventId,
        D03Retention.Kind[]? AuditKinds,
        bool RestrictionsCleared
    );

    /// <summary>Collects the metadata returned for the requested source checks.</summary>
    public sealed record Result(Billing? Billing, Chat? Chat, Audit? Audit);

    /// <summary>Reports whether Billing is reachable and whether a settlement date was found.</summary>
    public sealed record Billing(bool SourceAvailable, DateTimeOffset? SettledAt);

    /// <summary>Describes the conversation and report copies relevant to retention.</summary>
    public sealed record Chat(
        bool ConversationPresent,
        int MessageCount,
        int ReportCopies,
        DateTimeOffset? LastUserMessageAt,
        D03Retention.Preview Retention
    );

    /// <summary>Summarizes the comparison across the audit log and archive inventories.</summary>
    public sealed record Audit(
        int WorkflowRecords,
        int? NotificationRecords,
        int? ArchiveRecords,
        bool InventoriesMatch,
        DateTimeOffset? SelectedEventAt,
        D03Retention.Preview Retention
    );
}
