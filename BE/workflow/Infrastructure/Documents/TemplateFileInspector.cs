using System.Text.Json;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Domain.Exceptions;

namespace Caps.Workflow.Infrastructure.Documents;

/// <summary>Owns the bytes inspected and returned; the child receives no storage key or credentials.</summary>
public sealed class TemplateFileInspector : ITemplateFileInspector
{
    public async Task<byte[]> InspectAsync(
        Func<CancellationToken, Task<byte[]>> readContent,
        CancellationToken ct
    )
    {
        byte[]? inspected = null;
        var acknowledgement = await DocumentExportSandbox.RunAsync(
            async token =>
            {
                var content = await readContent(token);
                if (content.Length == 0 || content.Length > 50 * 1024 * 1024)
                    throw WorkflowErrors.TemplatePackageUnsafe();
                inspected = content.ToArray();
                return JsonSerializer.SerializeToUtf8Bytes(
                    new { Operation = "inspect", TemplateDocxBytes = inspected }
                );
            },
            ct
        );
        if (
            !acknowledgement.AsSpan().SequenceEqual(DocumentExportRequest.InspectionAcknowledgement)
        )
            throw WorkflowErrors.DocumentExportUnavailable();
        return inspected!;
    }
}
