using Caps.Workflow.Domain.Workspace;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>Publishes events when a chat answer report is resolved.</summary>
public interface IChatReportEvents
{
    /// <summary>An admin resolved a chat answer report as CONFIRMED or NOT_AN_ERROR.</summary>
    Task ResolvedAsync(ChatAnswerReport report, CancellationToken ct);
}
