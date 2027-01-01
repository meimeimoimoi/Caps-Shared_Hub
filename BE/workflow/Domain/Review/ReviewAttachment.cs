using System.IO.Compression;
using System.Security.Cryptography;
using Caps.Common.Domain;

namespace Caps.Workflow.Domain.Review;

/// <summary>A file a party added to a review case: material for the review, or evidence in a dispute.</summary>
public sealed class ReviewAttachment
{
    public const int MaxBytes = 50 * 1024 * 1024;

    // Per party, so one side cannot use up the other's room for evidence
    public const int MaxPerParty = 10;
    public const int MaxFileNameLength = 255;
    public const string Docx =
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

    public const string Xlsx = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    private static readonly byte[] ZipMagic = [0x50, 0x4B, 0x03, 0x04];

    private ReviewAttachment() { }

    public Guid Id { get; } = UuidV7.NewGuid();
    public Guid ReviewCaseId { get; private set; }
    public ReviewCase ReviewCase { get; } = default!;

    /// <summary>The expert's question this file answers; null for dispute evidence, claim papers and older files.</summary>
    public Guid? InfoRequestId { get; private set; }
    public InfoRequest? InfoRequest { get; private set; }

    /// <summary>
    /// A file sent to answer a question is a draft until the client presses send: the expert does not see it
    /// and the client may remove it; once the answer is sent it stays (2027-01-01). False when the question was
    /// not loaded, so a missing load never lets a file be removed.
    /// </summary>
    public bool IsDraft => InfoRequest is { } question && question.Status != InfoRequest.Answered;

    /// <summary>The object storage key; files are served only through an API that checks access.</summary>
    public string FileUrl { get; private set; } = default!;
    public string FileName { get; private set; } = default!;
    public string ContentType { get; private set; } = default!;
    public long SizeBytes { get; private set; }

    /// <summary>SHA-256 of the bytes as uploaded, so a file used as evidence can be shown unchanged; null for older files.</summary>
    public string? ContentHash { get; private set; }
    public Guid UploadedBy { get; private set; }
    public DateTimeOffset UploadedAt { get; private set; }

    // Only ReviewCase adds attachments, after checking who may and when
    internal static ReviewAttachment Create(
        Guid reviewCaseId,
        Guid uploadedBy,
        string? fileName,
        byte[] content,
        DateTimeOffset now,
        InfoRequest? question = null
    )
    {
        var attachment = new ReviewAttachment
        {
            ReviewCaseId = reviewCaseId,
            InfoRequestId = question?.Id,
            InfoRequest = question,
            UploadedBy = uploadedBy,
            ContentType = DetectType(content, allowExcel: true),
            // A file name is shown to the other party too, so it is no way around the contact check (2026-12-23)
            FileName = ContactText.Hide(NameOf(fileName)),
            SizeBytes = content.Length,
            ContentHash = Convert.ToHexStringLower(SHA256.HashData(content)),
            UploadedAt = now,
        };
        attachment.FileUrl = $"review-cases/{reviewCaseId}/{attachment.Id}";
        return attachment;
    }

    /// <summary>PDF, JPEG, PNG, WebP, Word (.docx) or, when allowed, Excel (.xlsx), told apart by the bytes; the name and the browser's type are not trusted.</summary>
    internal static string DetectType(byte[] content, bool allowExcel = false)
    {
        if (content.Length == 0)
        {
            throw WorkflowErrors.AttachmentRequired();
        }
        if (content.Length > MaxBytes)
        {
            throw WorkflowErrors.AttachmentTooLarge(MaxBytes);
        }
        return FileSignature.Detect(content)
            ?? OfficeType(content) switch
            {
                Docx => Docx,
                Xlsx when allowExcel => Xlsx,
                _ => throw WorkflowErrors.AttachmentTypeInvalid(),
            };
    }

    // Some browsers send a full path; keep only the name, trimmed and bounded
    internal static string NameOf(string? fileName)
    {
        var name = Path.GetFileName(fileName?.Trim() ?? "");
        if (string.IsNullOrEmpty(name) || name.Length > MaxFileNameLength)
        {
            throw WorkflowErrors.TextRequired("File name", MaxFileNameLength);
        }
        return name;
    }

    // Word and Excel files are zips told apart by their main part; macros, another zip or a broken one give null
    private static string? OfficeType(byte[] content)
    {
        if (!content.AsSpan().StartsWith(ZipMagic))
        {
            return null;
        }
        try
        {
            using var zip = new ZipArchive(new MemoryStream(content, writable: false));
            if (zip.GetEntry("word/document.xml") is not null)
            {
                return Docx;
            }
            return
                zip.GetEntry("xl/workbook.xml") is not null
                && zip.GetEntry("xl/vbaProject.bin") is null
                ? Xlsx
                : null;
        }
        catch (InvalidDataException)
        {
            return null;
        }
    }
}
