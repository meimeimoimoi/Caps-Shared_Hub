namespace Caps.Workflow.Application.Features.Documents;

public static class D03SourceEvidence
{
    public sealed record Selection(
        Guid? CaseId,
        Guid? ConversationId,
        Guid? AuditEventId,
        D03Retention.Kind[]? AuditKinds,
        bool RestrictionsCleared
    );

    public sealed record Result(Billing? Billing, Chat? Chat, Audit? Audit);

    public sealed record Billing(bool SourceAvailable, DateTimeOffset? SettledAt);

    public sealed record Chat(
        bool ConversationPresent,
        int MessageCount,
        int ReportCopies,
        DateTimeOffset? LastUserMessageAt,
        D03Retention.Preview Retention
    );

    public sealed record Audit(
        int WorkflowRecords,
        int? NotificationRecords,
        int? ArchiveRecords,
        bool InventoriesMatch,
        DateTimeOffset? SelectedEventAt,
        D03Retention.Preview Retention
    );
}
