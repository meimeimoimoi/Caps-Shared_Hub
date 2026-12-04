using System.ComponentModel.DataAnnotations;
using Caps.Ingestion.Features.Documents;

namespace Caps.Ingestion.DTOs.Requests;

/// <summary>Rejects a pending document; the reason is kept with it.</summary>
public sealed record RejectDocumentRequest([Required, MaxLength(1000)] string Reason)
{
    public RejectDocumentCommand ToCommand(
        Guid reviewerUserId,
        string? reviewerEmail,
        Guid documentId
    ) => new(reviewerUserId, reviewerEmail, documentId, Reason);
}

/// <summary>Ticks one parsed unit off the review checklist; unitId is units[].id in contentJson.</summary>
public sealed record MarkUnitReviewedRequest([Required, MaxLength(128)] string UnitId)
{
    public MarkUnitReviewedCommand ToCommand(Guid documentId) => new(documentId, UnitId);
}

/// <summary>Sends a pending upload back to parsing; the reason is kept in metadata.reprocess.</summary>
public sealed record ReprocessDocumentRequest([Required, MaxLength(1000)] string Reason)
{
    public ReprocessDocumentCommand ToCommand(Guid userId, Guid documentId) =>
        new(userId, documentId, Reason);
}

/// <summary>Stops the AI from using an indexed version; the reason is kept in metadata.retire.</summary>
public sealed record RetireDocumentRequest([Required, MaxLength(1000)] string Reason)
{
    public RetireDocumentCommand ToCommand(Guid userId, Guid documentId) =>
        new(userId, documentId, Reason);
}

/// <summary>Soft-deletes a knowledge document; the reason is kept in metadata.delete.</summary>
public sealed record DeleteDocumentRequest([Required, MaxLength(1000)] string Reason);

/// <summary>A legal document file uploaded by a Knowledge Admin, with the metadata of its legal source.</summary>
public sealed class UploadDocumentRequest
{
    /// <summary>PDF or DOCX, at most 20 MB.</summary>
    public IFormFile? File { get; init; }

    /// <summary>Official number, e.g. 47/2024/TT-BGTVT; a number already stored adds a new version.</summary>
    [Required, MaxLength(256)]
    public string DocumentNumber { get; init; } = "";

    /// <summary>Document type as named on vbpl.vn, e.g. Luật, Nghị định, Thông tư, Quyết định.</summary>
    [Required, MaxLength(128)]
    public string DocType { get; init; } = "";

    [MaxLength(512)]
    public string? IssuingAuthority { get; init; }

    [Required, MaxLength(2000)]
    public string Title { get; init; } = "";

    [Required]
    public DateOnly? IssuedDate { get; init; }

    [Required]
    public DateOnly? EffectiveFrom { get; init; }

    public DateOnly? EffectiveTo { get; init; }

    public UploadDocumentCommand ToCommand(Guid userId, byte[] content) =>
        new(
            userId,
            File?.FileName ?? "",
            content,
            DocumentNumber.Trim(),
            DocType.Trim(),
            IssuingAuthority?.Trim(),
            Title.Trim(),
            IssuedDate,
            EffectiveFrom,
            EffectiveTo
        );
}

/// <summary>Updates validity dates or lifecycle status of a knowledge document and its indexed vectors.</summary>
public sealed record UpdateDocumentMetadataRequest
{
    public DateOnly? EffectiveFrom { get; init; }
    public DateOnly? EffectiveTo { get; init; }
    public bool ClearEffectiveTo { get; init; }

    /// <summary>Allowed lifecycle statuses: INDEXED, EXPIRED, REVOKED, ARCHIVED.</summary>
    [MaxLength(32)]
    public string? Status { get; init; }

    /// <summary>Required when Status changes; kept in metadata.retire (or metadata.reopen for INDEXED).</summary>
    [MaxLength(1000)]
    public string? Reason { get; init; }
}

/// <summary>Body of POST /documents/{id}/reviewed-units/batch: the units to tick, at most 2000.</summary>
public sealed record MarkUnitsReviewedRequest(
    [Required, MinLength(1), MaxLength(2000)] string[] UnitIds
)
{
    public MarkUnitsReviewedCommand ToCommand(Guid documentId) => new(documentId, UnitIds);
}
