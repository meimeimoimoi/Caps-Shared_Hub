using System.ComponentModel.DataAnnotations;

namespace Caps.Common.Application;

/// <summary>Bounds encoded chat inputs before any downstream base64 decode.</summary>
public static class ChatAttachmentLimits
{
    public const int MaxFiles = 3;
    public const int MaxFileBytes = 5 * 1024 * 1024;
    public const int MaxTotalBytes = 10 * 1024 * 1024;
    public const int MaxEncodedChars = ((MaxFileBytes + 2) / 3) * 4;
    public const int MaxRequestBytes = 16 * 1024 * 1024;

    public static IEnumerable<ValidationResult> Validate(IEnumerable<string?>? contents)
    {
        var count = 0;
        long total = 0;
        foreach (var encoded in contents ?? [])
        {
            if (++count > MaxFiles)
            {
                yield return new("Attachments cannot exceed 3 files.", ["Attachments"]);
                yield break;
            }
            if (encoded is null || encoded.Length == 0)
            {
                yield return new("Attachment content is required.", ["Attachments"]);
                yield break;
            }
            if (encoded.Length > MaxEncodedChars)
            {
                yield return new("Attachment encoded size exceeds its limit.", ["Attachments"]);
                yield break;
            }
            var value = encoded.Trim();
            var length = value.Length;
            if (length == 0)
            {
                yield return new("Attachment content is required.", ["Attachments"]);
                yield break;
            }
            var padding =
                value.EndsWith("==", StringComparison.Ordinal) ? 2
                : value.EndsWith('=') ? 1
                : 0;
            var bytes = Math.Max(0L, ((long)(length / 4) * 3) - padding);
            if (bytes > MaxFileBytes || (total += bytes) > MaxTotalBytes)
            {
                yield return new("Attachment byte budget exceeded.", ["Attachments"]);
                yield break;
            }
        }
    }
}
