using DocumentFormat.OpenXml.Packaging;

namespace Caps.Workflow.Infrastructure.Documents;

/// <summary>
/// Keeps the content hash of an exported version in the file's properties instead of on the page,
/// so the printed form stays clean while a downloaded file can still be matched to its stored version.
/// </summary>
internal static class ExportFileMetadata
{
    /// <summary>Keywords entry; Word and LibreOffice both carry Keywords into an exported PDF.</summary>
    public static string Keywords(string contentHash) => $"content-hash:{contentHash}";

    public static void Apply(WordprocessingDocument document, string title, string contentHash)
    {
        var properties = document.PackageProperties;
        properties.Title = title;
        properties.Identifier = contentHash;
        properties.Keywords = Keywords(contentHash);
    }
}
