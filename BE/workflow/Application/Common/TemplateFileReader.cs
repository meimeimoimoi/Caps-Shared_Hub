using Caps.Workflow.Application.Abstractions;

namespace Caps.Workflow.Application.Common;

/// <summary>Reads one owned, bounded snapshot without exposing storage exceptions or paths.</summary>
public static class TemplateFileReader
{
    public static async Task<byte[]> ReadAsync(
        IObjectStorage storage,
        string fileKey,
        CancellationToken ct
    )
    {
        try
        {
            await using var stream = await storage.OpenAsync(fileKey, ct);
            await using var buffer = new MemoryStream();
            const int maxBytes = 50 * 1024 * 1024;
            var chunk = new byte[65536];
            int count;
            while (
                (
                    count = await stream.ReadAsync(
                        chunk.AsMemory(
                            0,
                            (int)Math.Min(chunk.Length, maxBytes - buffer.Length + 1)
                        ),
                        ct
                    )
                ) > 0
            )
            {
                if (buffer.Length + count > maxBytes)
                {
                    throw Caps.Workflow.Domain.Exceptions.WorkflowErrors.TemplatePackageUnsafe();
                }
                await buffer.WriteAsync(chunk.AsMemory(0, count), ct);
            }
            if (buffer.Length == 0)
            {
                throw Caps.Workflow.Domain.Exceptions.WorkflowErrors.TemplatePackageUnsafe();
            }
            return buffer.ToArray();
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Caps.Common.Domain.AppException ex) when (ex.Code == "WORKFLOW_TEMPLATE_UNSAFE")
        {
            throw;
        }
        catch
        {
            throw Caps.Workflow.Domain.Exceptions.WorkflowErrors.DocumentExportUnavailable();
        }
    }
}
