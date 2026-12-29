using System.IO.Compression;
using System.Xml;
using Caps.Auth.Application.Abstractions.Persistence;
using Caps.Auth.Domain.Users;
using Caps.Common.Security;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;

namespace Caps.Auth.Infrastructure.Persistence;

public sealed class LegalImports(IConfiguration config) : ILegalImports, IDisposable
{
    private readonly MemoryCache cache = new(
        new MemoryCacheOptions { SizeLimit = 96 * 1024 * 1024 }
    );
    private readonly StoredFileScan scanner = new(
        config.GetValue<int>("Storage:LocalFileScanPort")
    );

    public void Dispose()
    {
        scanner.Dispose();
        cache.Dispose();
    }

    public Guid Stage(Guid user, string kind, LegalCopy copy)
    {
        LegalRevision.ValidateKind(kind);
        var id = Guid.NewGuid();
        cache.Set(
            (user, kind, id),
            copy,
            new MemoryCacheEntryOptions
            {
                AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(5),
                Size = System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(copy).Length,
            }
        );
        return id;
    }

    public LegalCopy Read(Guid user, string kind, Guid id) =>
        cache.Get<LegalCopy>((user, kind, id)) ?? throw LegalSource.Invalid();

    public LegalSource? Resolve(Guid user, string kind, string language, Guid id) =>
        cache.Get<LegalSource>((user, kind, language, id));

    public async Task<LegalSource> InspectAsync(
        Guid user,
        string kind,
        string language,
        string name,
        byte[] bytes,
        CancellationToken ct
    )
    {
        LegalRevision.ValidateKind(kind);
        if (language is not ("vi" or "en"))
            throw LegalSource.Invalid();
        var digest = await scanner.ScanAsync(bytes, ct);
        var file = LegalSource.Create(Path.GetFileName(name), bytes, digest);
        CheckPackage(bytes);
        cache.Set(
            (user, kind, language, file.Id),
            file,
            new MemoryCacheEntryOptions
            {
                AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(60),
                Size = bytes.Length,
            }
        );
        return file;
    }

    public async Task VerifyAsync(LegalSource file, CancellationToken ct)
    {
        if (await scanner.ScanAsync(file.Bytes, ct) != file.Digest)
            throw LegalSource.Invalid();
    }

    public static void CheckPackage(byte[] bytes)
    {
        try
        {
            using var zip = new ZipArchive(new MemoryStream(bytes, false), ZipArchiveMode.Read);
            if (
                zip.Entries.Count > 1024
                || zip.GetEntry("word/document.xml") == null
                || zip.GetEntry("[Content_Types].xml") == null
            )
            {
                throw LegalSource.Invalid();
            }
            long total = 0;
            var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var word = false;
            var type = false;
            foreach (var entry in zip.Entries)
            {
                var name = entry.FullName.ToLowerInvariant();
                if (
                    !names.Add(name)
                    || name.Contains("..")
                    || name.Contains('\\')
                    || name.StartsWith('/')
                    || name.Contains("vbaproject")
                    || name.Contains("/embeddings/")
                    || name.Contains("/activex/")
                    || entry.Length > 20 * 1024 * 1024
                    || (total += entry.Length) > 40 * 1024 * 1024
                )
                {
                    throw LegalSource.Invalid();
                }
                if (
                    !name.EndsWith(".xml", StringComparison.Ordinal)
                    && !name.EndsWith(".rels", StringComparison.Ordinal)
                )
                {
                    continue;
                }
                using var stream = entry.Open();
                using var reader = XmlReader.Create(
                    stream,
                    new XmlReaderSettings
                    {
                        DtdProcessing = DtdProcessing.Prohibit,
                        XmlResolver = null,
                        MaxCharactersInDocument = 20 * 1024 * 1024,
                    }
                );
                while (reader.Read())
                {
                    if (reader.Depth > 100)
                        throw LegalSource.Invalid();
                    if (reader.NodeType != XmlNodeType.Element)
                        continue;
                    if (
                        name == "word/document.xml"
                        && reader.Depth == 0
                        && reader.LocalName == "document"
                        && reader.NamespaceURI
                            == "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
                    )
                    {
                        word = true;
                    }
                    if (
                        name == "[content_types].xml"
                        && reader.GetAttribute("PartName") == "/word/document.xml"
                        && reader.GetAttribute("ContentType")
                            == "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"
                    )
                    {
                        type = true;
                    }
                    if (
                        reader.LocalName == "altChunk"
                        || (
                            reader.GetAttribute("TargetMode") == "External"
                            && reader
                                .GetAttribute("Type")
                                ?.EndsWith("/hyperlink", StringComparison.Ordinal) != true
                        )
                    )
                    {
                        throw LegalSource.Invalid();
                    }
                }
            }
            if (!word || !type)
                throw LegalSource.Invalid();
        }
        catch (Exception ex)
            when (ex
                    is InvalidDataException
                        or XmlException
                        or IOException
                        or NotSupportedException
                        or ArgumentException
            )
        {
            throw LegalSource.Invalid();
        }
    }
}
