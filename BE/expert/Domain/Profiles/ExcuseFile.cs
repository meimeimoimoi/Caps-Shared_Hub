namespace Caps.Expert.Domain.Profiles;

/// <summary>One evidence file of an excuse or field request; kept in private storage.</summary>
public sealed class ExcuseFile
{
    private ExcuseFile() { }

    public Guid Id { get; private set; }
    public string FileName { get; private set; } = default!;
    public string ContentType { get; private set; } = default!;
    public long SizeBytes { get; private set; }

    /// <summary>Content hash, so a file already reviewed is not taken as new evidence; null for excuse files.</summary>
    public string? Sha256 { get; private set; }

    /// <summary>Key in object storage; files are read back only through the API.</summary>
    public string StorageKey { get; private set; } = default!;

    public static ExcuseFile Create(
        Guid ownerId,
        string fileName,
        string contentType,
        long sizeBytes,
        string folder = "violations",
        string? sha256 = null
    )
    {
        var id = Guid.NewGuid();
        return new()
        {
            Id = id,
            FileName = Path.GetFileName(fileName),
            ContentType = contentType,
            SizeBytes = sizeBytes,
            Sha256 = sha256,
            StorageKey = $"{folder}/{ownerId}/{id}",
        };
    }
}
