using System.Text.Json;
using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions.Documents;
using Caps.Workflow.Domain.Exceptions;
using Caps.Workflow.Domain.Review;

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
                if (content.Length == 0 || content.Length > ReviewAttachment.MaxBytes)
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

    public async Task<byte[]> PrepareUploadAsync(byte[] content, CancellationToken ct)
    {
        if (content.Length == 0)
            throw WorkflowErrors.TemplateFormatInvalid();
        if (content.Length > ReviewAttachment.MaxBytes)
            throw WorkflowErrors.TemplateTooLarge();
        byte[] prepared;
        try
        {
            prepared = await DocumentExportSandbox.RunAsync(
                _ =>
                    Task.FromResult(
                        JsonSerializer.SerializeToUtf8Bytes(
                            new { Operation = "prepare-upload", TemplateDocxBytes = content }
                        )
                    ),
                ct
            );
        }
        catch (AppException error) when (error.Code == "WORKFLOW_EXPORT_UNAVAILABLE")
        {
            // Older worker images can still admit files that pass strict inspection as-is.
            return await InspectAsync(_ => Task.FromResult(content), ct);
        }
        if (!prepared.AsSpan().StartsWith("PK\u0003\u0004"u8))
            throw WorkflowErrors.DocumentExportUnavailable();
        return prepared;
    }
}
