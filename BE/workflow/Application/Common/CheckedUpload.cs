using Caps.Common.Domain;
using Caps.Workflow.Application.Abstractions;

namespace Caps.Workflow.Application.Common;

/// <summary>Links the storage scan verdict to the version submitted for storage.</summary>
public static class CheckedUpload
{
    public static async Task PutCheckedAsync(
        this IObjectStorage storage,
        string key,
        byte[] bytes,
        string type,
        Guid actor,
        Guid entityId,
        Guid versionId,
        bool isCase,
        IFileActivity? activity,
        CancellationToken ct
    )
    {
        try
        {
            await storage.PutAsync(key, bytes, type, ct);
        }
        catch (AppException error) when (activity != null)
        {
            await activity.RefusedAsync(actor, entityId, versionId, isCase, error.Code);
            throw;
        }
        activity?.Stored(actor, entityId, versionId, isCase, storage.ScansUploads);
    }
}
