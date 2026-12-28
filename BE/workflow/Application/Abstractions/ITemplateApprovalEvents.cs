using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>Writes an audit event and notifies the queue or the submitting maker.</summary>
public interface ITemplateApprovalEvents
{
    void Record(TemplateVersion version, Guid actor, DateTimeOffset now);

    /// <summary>The template was paused or reopened: experts who take its type are told.</summary>
    void ActiveChanged(TemplateVersion published, DateTimeOffset now);
}
