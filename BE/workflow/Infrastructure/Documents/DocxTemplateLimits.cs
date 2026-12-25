namespace Caps.Workflow.Infrastructure.Documents;

internal sealed record DocxTemplateLimits(
    long ArchiveBytes = Caps.Workflow.Domain.Review.ReviewAttachment.MaxBytes,
    int Entries = 256,
    long XmlBytes = 2 * 1024 * 1024,
    long TotalXmlBytes = 10 * 1024 * 1024,
    long TotalBytes = 64 * 1024 * 1024,
    int Depth = 64,
    int Elements = 100_000,
    long ImagePixels = 12_000_000,
    long TotalImagePixels = 60_000_000
);
