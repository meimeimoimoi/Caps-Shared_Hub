namespace Caps.Workflow.Application.Abstractions.Documents;

/// <summary>Returns an owned copy only after inspecting it in the isolated worker.</summary>
public interface ITemplateFileInspector
{
    /// <summary>The content producer must honor cancellation; admission happens before it runs.</summary>
    Task<byte[]> InspectAsync(
        Func<CancellationToken, Task<byte[]>> readContent,
        CancellationToken ct
    );

    /// <summary>Prepares upload bytes and checks the resulting package in the isolated worker.</summary>
    Task<byte[]> PrepareUploadAsync(byte[] content, CancellationToken ct) =>
        InspectAsync(_ => Task.FromResult(content), ct);
}
