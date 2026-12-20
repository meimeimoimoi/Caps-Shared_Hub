using System.Text.Json;
using Caps.Common.Domain;

namespace Caps.Common.Persistence;

/// <summary>An operator-owned manifest published after a candidate scanner passes its health checks.</summary>
internal sealed record FileScanManifest(
    int Port,
    long Generation,
    long MinimumGeneration,
    long PublishedAt,
    long CheckedAt,
    string Revision,
    string EngineVersion
)
{
    public static FileScanManifest Read(string path)
    {
        try
        {
            using var stream = File.Open(
                path,
                FileMode.Open,
                FileAccess.Read,
                FileShare.Read | FileShare.Delete
            );
            if (stream.Length is <= 0 or > 4096)
            {
                throw Unavailable();
            }
            var bytes = new byte[stream.Length];
            stream.ReadExactly(bytes);
            var value = JsonSerializer.Deserialize<FileScanManifest>(bytes);
            var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            if (
                value is null
                || value.Port is < 1 or > 65535
                || value.MinimumGeneration <= 0
                || value.Generation < value.MinimumGeneration
                || value.PublishedAt <= 0
                || value.CheckedAt < value.PublishedAt
                || value.CheckedAt > now + 300
                || value.Revision is null
                || value.Revision.Length != 64
                || !value.Revision.All(Uri.IsHexDigit)
                || value.EngineVersion is null
                || value.EngineVersion.Length > 256
                || !value.EngineVersion.StartsWith("Microsoft Defender ", StringComparison.Ordinal)
            )
            {
                throw Unavailable();
            }
            return value;
        }
        catch (Exception ex)
            when (ex is IOException or JsonException or UnauthorizedAccessException)
        {
            throw Unavailable();
        }
    }

    public void RequireFresh()
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        if (now - CheckedAt > 72 * 3600 || now - PublishedAt > 72 * 3600)
        {
            throw Unavailable();
        }
    }

    public static AppException Unavailable() =>
        new(
            ErrorType.Unavailable,
            "FILE_SCAN_UNAVAILABLE",
            "File verification is temporarily unavailable."
        );
}
