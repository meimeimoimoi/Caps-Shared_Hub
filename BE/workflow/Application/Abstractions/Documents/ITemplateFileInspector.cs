namespace Caps.Workflow.Application.Abstractions.Documents;

/// <summary>Returns an owned copy only after inspecting it in the isolated worker.</summary>
public interface ITemplateFileInspector
{
    /// <summary>The content producer must honor cancellation; admission happens before it runs.</summary>
    Task<byte[]> InspectAsync(
        Func<CancellationToken, Task<byte[]>> readContent,
        CancellationToken ct
    );
}
