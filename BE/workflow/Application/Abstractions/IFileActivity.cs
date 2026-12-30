using Caps.Workflow.Application.DTOs.Responses;

namespace Caps.Workflow.Application.Abstractions;

/// <summary>File processing and transfer outcomes, without storage keys or file contents.</summary>
public interface IFileActivity
{
    /// <summary>Stages a successful storage check in the upload transaction.</summary>
    void Stored(Guid actor, Guid entityId, Guid versionId, bool isCase, bool scanned);

    /// <summary>Records the controlled error category in a separate transaction.</summary>
    Task RefusedAsync(Guid actor, Guid entityId, Guid versionId, bool isCase, string errorCode);

    /// <summary>Records what the server observed, not whether a recipient read the document.</summary>
    Task DeliveryAsync(VersionDelivery delivery, string outcome);
}
