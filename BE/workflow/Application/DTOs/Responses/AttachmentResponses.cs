using Caps.Workflow.Domain.Review;

namespace Caps.Workflow.Application.DTOs.Responses;

/// <summary>
/// A file of a review case. PaperName is the checklist paper it was sent as with the booking; null for a file added later.
/// </summary>
/// <param name="UploadedBy">The account that added it: the case's client or expert.</param>
/// <param name="Draft">The client's answer file not sent yet: removable by them, hidden from the expert.</param>
public sealed record AttachmentResponse(
    string Id,
    string FileName,
    string ContentType,
    long SizeBytes,
    string UploadedBy,
    DateTimeOffset UploadedAt,
    string? PaperName = null,
    bool Draft = false
)
{
    public static AttachmentResponse From(ReviewAttachment a) =>
        new(
            a.Id.ToString(),
            a.FileName,
            a.ContentType,
            a.SizeBytes,
            a.UploadedBy.ToString(),
            a.UploadedAt,
            Draft: a.IsDraft
        );
}

/// <summary>A file's bytes to send back, with its detected type and original name.</summary>
public sealed record AttachmentFile(Stream Content, string ContentType, string FileName)
{
    public VersionDelivery? VersionDelivery { get; init; }
    public DisputeFileDelivery? DisputeDelivery { get; init; }
}

/// <summary>The exact version associated with a file response.</summary>
public sealed record VersionDelivery(
    Guid Actor,
    Guid DocumentId,
    Guid VersionId,
    int? Version,
    Guid? CaseId
);

/// <summary>Links a dispute file response to its recorded access decision.</summary>
public sealed record DisputeFileDelivery(
    Guid CaseId,
    Guid DisputeId,
    Guid FileId,
    Guid ActorId,
    Guid? GrantId,
    Guid AccessId,
    string? PreviewRevision
);
