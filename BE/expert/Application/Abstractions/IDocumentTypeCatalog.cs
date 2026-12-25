namespace Caps.Expert.Application.Abstractions;

/// <summary>The document types clients can book; the workflow service owns them.</summary>
public interface IDocumentTypeCatalog
{
    /// <summary>
    /// The expert fields of which a reviewer of the type needs one; null when no such type is open for review.
    /// Throws DOCUMENT_TYPES_UNAVAILABLE when the catalog cannot be read.
    /// </summary>
    Task<string[]?> FieldsOfAsync(string documentType, CancellationToken ct);
}
