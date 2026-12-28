using System.Text.Json;
using Caps.Common.Application;
using Caps.Contracts;
using Caps.Workflow.Application.Abstractions;
using Caps.Workflow.Domain.Workspace;
using Caps.Workflow.Infrastructure.Persistence;

namespace Caps.Workflow.Infrastructure.Messaging;

public sealed class TemplateApprovalEvents(WorkflowDbContext db) : ITemplateApprovalEvents
{
    public void Record(TemplateVersion version, Guid actor, DateTimeOffset now)
    {
        var proposal = version.Proposal!;
        var id = proposal.Revision;
        Add(
            id,
            new AuditRecordedEvent(
                id,
                "workflow",
                "TEMPLATE_VERSION",
                version.Id,
                "TEMPLATE_" + version.Status,
                actor,
                JsonSerializer.Serialize(
                    new
                    {
                        version.Template.Code,
                        version.VersionNo,
                        proposal.RejectionReason,
                    },
                    JsonSerializerOptions.Web
                ),
                now
            ),
            now
        );
        var changed = Guid.NewGuid();
        Add(
            changed,
            new RealtimeChangedEvent(
                changed,
                "workflow.templates",
                [proposal.SubmittedBy!.Value],
                [nameof(Permission.TemplateApprove), nameof(Permission.KnowledgeManage)],
                now
            ),
            now
        );
        if (version.Status == TemplateVersionStatus.PendingApproval)
        {
            var submitted = Guid.NewGuid();
            Add(
                submitted,
                new TemplateSubmittedEvent(
                    submitted,
                    version.TemplateId,
                    version.Template.Code,
                    version.TaxYear,
                    now
                ),
                now
            );
            return;
        }
        var notification = Guid.NewGuid();
        Add(
            notification,
            new TemplateDecidedEvent(
                notification,
                proposal.SubmittedBy.Value,
                version.TemplateId,
                version.Template.Code,
                version.Status,
                now
            ),
            now
        );
    }

    public void ActiveChanged(TemplateVersion published, DateTimeOffset now)
    {
        var id = Guid.NewGuid();
        Add(
            id,
            new TemplateActiveChangedEvent(
                id,
                published.TemplateId,
                published.Template.Code,
                published.Proposal?.Name ?? published.Template.Name,
                published.Template.IsActive,
                now
            ),
            now
        );
    }

    private void Add<T>(Guid id, T message, DateTimeOffset now) =>
        db.EventOutbox.Add(
            new EventOutboxEntry
            {
                Id = id,
                MessageType = typeof(T).FullName!,
                Payload = JsonSerializer.Serialize(message),
                CreatedAt = now,
            }
        );
}
