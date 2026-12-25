using System.IO.Compression;
using System.Text;
using System.Xml;

namespace Caps.Workflow.Infrastructure.Documents;

/// <summary>Inspects the complete package before OpenXML or a converter receives it, inside the worker.</summary>
internal sealed class DocxTemplateValidator
{
    private const string TypesNs = "http://schemas.openxmlformats.org/package/2006/content-types";
    private const string RelsNs = "http://schemas.openxmlformats.org/package/2006/relationships";
    private const string RelBase =
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
    private const string WordNs = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    private const string StrictWordNs = "http://purl.oclc.org/ooxml/wordprocessingml/main";
    private const string WordType =
        "application/vnd.openxmlformats-officedocument.wordprocessingml.";
    private static readonly string[] XmlKinds =
    {
        "document.main",
        "styles",
        "settings",
        "numbering",
        "fontTable",
        "webSettings",
        "footnotes",
        "endnotes",
        "comments",
        "header",
        "footer",
    };
    private readonly DocxTemplateLimits limits;
    private readonly Dictionary<string, string> defaults = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, string> overrides = new(StringComparer.OrdinalIgnoreCase);
    private readonly List<(string Owner, string Kind, string Target)> relationships = [];
    private long totalBytes;
    private long xmlBytes;
    private long imagePixels;
    private int elements;
    private bool mainDocument;

    private DocxTemplateValidator(DocxTemplateLimits limits)
    {
        this.limits = limits;
    }

    public static void Validate(byte[] data, DocxTemplateLimits? limits = null)
    {
        try
        {
            new DocxTemplateValidator(limits ?? new()).Inspect(data);
        }
        catch (Exception ex)
            when (ex
                    is InvalidDataException
                        or XmlException
                        or IOException
                        or ArgumentException
                        or NotSupportedException
                        or OverflowException
            )
        {
            throw new TemplatePackageException();
        }
    }

    private void Inspect(byte[] data)
    {
        if (!data.AsSpan().StartsWith("PK\u0003\u0004"u8))
            throw new TemplatePackageException(TemplateRejection.InvalidFormat);
        if (data.LongLength > limits.ArchiveBytes)
            throw new TemplatePackageException(TemplateRejection.SizeLimit);
        using var archive = new ZipArchive(
            new MemoryStream(data, writable: false),
            ZipArchiveMode.Read
        );
        if (archive.Entries.Count > limits.Entries)
        {
            throw new TemplatePackageException();
        }
        var parts = new Dictionary<string, ZipArchiveEntry>(StringComparer.OrdinalIgnoreCase);
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var entry in archive.Entries)
        {
            var name = entry.FullName;
            if (
                !ValidName(name.TrimEnd('/'))
                || !names.Add(name.TrimEnd('/'))
                || (entry.ExternalAttributes >> 16 & 0xF000) == 0xA000
            )
            {
                throw new TemplatePackageException();
            }
            if (name.EndsWith('/'))
            {
                if (entry.Length != 0)
                {
                    throw new TemplatePackageException();
                }
                continue;
            }
            parts.Add(name, entry);
        }
        if (
            !parts.TryGetValue("[Content_Types].xml", out var contentTypes)
            || !parts.ContainsKey("_rels/.rels")
            || !parts.ContainsKey("word/document.xml")
        )
        {
            throw new TemplatePackageException();
        }
        InspectPart(contentTypes, "types");
        foreach (var part in parts.Values)
        {
            if (part.FullName == "[Content_Types].xml")
            {
                continue;
            }
            var expected = ExpectedType(part.FullName);
            var effective =
                overrides.GetValueOrDefault(part.FullName)
                ?? defaults.GetValueOrDefault(Path.GetExtension(part.FullName).TrimStart('.'));
            if (
                expected is null
                || !string.Equals(expected, effective, StringComparison.OrdinalIgnoreCase)
            )
            {
                throw new TemplatePackageException();
            }
            InspectPart(
                part,
                expected.StartsWith("image/", StringComparison.Ordinal) ? expected : "xml"
            );
        }
        if (!mainDocument || overrides.Keys.Any(name => !parts.ContainsKey(name)))
        {
            throw new TemplatePackageException();
        }
        var mainRelations = 0;
        foreach (var rel in relationships)
        {
            if (rel.Owner.Length != 0 && !parts.ContainsKey(rel.Owner))
            {
                throw new TemplatePackageException();
            }
            if (rel.Kind == "hyperlink-external")
            {
                continue;
            }
            if (!parts.ContainsKey(rel.Target) || !Matches(rel.Kind, rel.Target))
            {
                throw new TemplatePackageException();
            }
            if (rel.Owner.Length == 0)
            {
                if (rel.Kind == "officeDocument")
                {
                    mainRelations++;
                }
                else if (
                    rel.Kind
                    is not (
                        "core-properties"
                        or "extended-properties"
                        or "custom-properties"
                        or "thumbnail"
                    )
                )
                {
                    throw new TemplatePackageException();
                }
            }
            else if (
                rel.Kind
                is "officeDocument"
                    or "core-properties"
                    or "extended-properties"
                    or "custom-properties"
                    or "thumbnail"
            )
            {
                throw new TemplatePackageException();
            }
        }
        if (mainRelations != 1)
        {
            throw new TemplatePackageException();
        }
    }

    private void InspectPart(ZipArchiveEntry entry, string kind)
    {
        var isXml = kind is "types" or "xml";
        var max = isXml ? limits.XmlBytes : limits.TotalBytes;
        if (entry.Length > max)
        {
            throw new TemplatePackageException();
        }
        using var stream = new TemplatePartStream(
            entry.Open(),
            max,
            count =>
            {
                totalBytes += count;
                if (isXml)
                {
                    xmlBytes += count;
                }
                if (totalBytes > limits.TotalBytes || xmlBytes > limits.TotalXmlBytes)
                {
                    throw new TemplatePackageException();
                }
            }
        );
        if (isXml)
        {
            InspectXml(stream, entry.FullName, kind == "types");
        }
        else
        {
            var pixels = TemplateImageHeader.Pixels(stream, kind);
            imagePixels += pixels;
            if (pixels > limits.ImagePixels || imagePixels > limits.TotalImagePixels)
            {
                throw new TemplatePackageException();
            }
        }
        Span<byte> chunk = stackalloc byte[4096];
        while (stream.Read(chunk) != 0) { }
        if (stream.BytesRead != entry.Length)
        {
            throw new TemplatePackageException();
        }
    }

    private void InspectXml(Stream stream, string name, bool types)
    {
        using var reader = XmlReader.Create(
            stream,
            new XmlReaderSettings
            {
                DtdProcessing = DtdProcessing.Prohibit,
                XmlResolver = null,
                MaxCharactersInDocument = limits.XmlBytes,
                MaxCharactersFromEntities = limits.XmlBytes,
                CloseInput = false,
            }
        );
        var root = false;
        var rels = name.EndsWith(".rels", StringComparison.Ordinal);
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var fields = new Stack<StringBuilder>();
        while (reader.Read())
        {
            if (reader.Depth > limits.Depth || reader.NodeType == XmlNodeType.ProcessingInstruction)
            {
                throw new TemplatePackageException();
            }
            if (reader.NodeType != XmlNodeType.Element)
            {
                continue;
            }
            if (++elements > limits.Elements)
            {
                throw new TemplatePackageException();
            }
            if (
                reader.NamespaceURI
                    is "urn:schemas-microsoft-com:vml"
                        or "urn:schemas-microsoft-com:office:office"
                        or "http://www.w3.org/2000/svg"
                        or "http://www.w3.org/1999/xhtml"
                || reader.GetAttribute("base", "http://www.w3.org/XML/1998/namespace") is not null
                || reader.GetAttribute("link", RelBase.TrimEnd('/')) is not null
                || reader.GetAttribute(
                    "link",
                    "http://purl.oclc.org/ooxml/officeDocument/relationships"
                )
                    is not null
            )
            {
                throw new TemplatePackageException(
                    reader.NamespaceURI
                        is "urn:schemas-microsoft-com:vml"
                            or "urn:schemas-microsoft-com:office:office"
                        ? TemplateRejection.LegacyDrawing
                        : TemplateRejection.Unsupported
                );
            }
            if (!root)
            {
                root = true;
                if (
                    (types && (reader.LocalName != "Types" || reader.NamespaceURI != TypesNs))
                    || (
                        rels
                        && (reader.LocalName != "Relationships" || reader.NamespaceURI != RelsNs)
                    )
                )
                {
                    throw new TemplatePackageException();
                }
                if (!types && !rels && !CorrectRoot(name, reader.LocalName, reader.NamespaceURI))
                {
                    throw new TemplatePackageException();
                }
                if (name == "word/document.xml")
                {
                    if (reader.LocalName != "document" || !IsWord(reader.NamespaceURI))
                    {
                        throw new TemplatePackageException();
                    }
                    mainDocument = true;
                }
            }
            if (types)
            {
                if (reader.Depth == 0)
                {
                    continue;
                }
                if (reader.Depth != 1 || reader.NamespaceURI != TypesNs)
                {
                    throw new TemplatePackageException();
                }
                var type = Attribute(reader, "ContentType");
                if (reader.LocalName == "Default")
                {
                    var ext = Attribute(reader, "Extension");
                    var allowed = ext.ToLowerInvariant() switch
                    {
                        "xml" => AllowedXmlType(type) ? type : null,
                        "rels" => "application/vnd.openxmlformats-package.relationships+xml",
                        "psmdcp" => "application/vnd.openxmlformats-package.core-properties+xml",
                        "png" => "image/png",
                        "jpg" or "jpeg" => "image/jpeg",
                        _ => null,
                    };
                    if (allowed != type && ext.ToLowerInvariant() is "ttf" or "otf" or "odttf")
                        throw new TemplatePackageException(TemplateRejection.EmbeddedFont);
                    if (allowed != type || !defaults.TryAdd(ext, type))
                    {
                        throw new TemplatePackageException();
                    }
                }
                else if (reader.LocalName == "Override")
                {
                    var path = Attribute(reader, "PartName");
                    if (
                        !path.StartsWith('/')
                        || !ValidName(path[1..])
                        || ExpectedType(path[1..]) != type
                        || !overrides.TryAdd(path[1..], type)
                    )
                    {
                        throw new TemplatePackageException();
                    }
                }
                else
                {
                    throw new TemplatePackageException();
                }
                continue;
            }
            if (rels)
            {
                if (reader.Depth == 0)
                {
                    continue;
                }
                if (
                    reader.Depth != 1
                    || reader.NamespaceURI != RelsNs
                    || reader.LocalName != "Relationship"
                )
                {
                    throw new TemplatePackageException();
                }
                if (!ids.Add(Attribute(reader, "Id")))
                {
                    throw new TemplatePackageException();
                }
                AddRelationship(
                    name,
                    Attribute(reader, "Type"),
                    Attribute(reader, "Target"),
                    reader.GetAttribute("TargetMode")
                );
                continue;
            }
            if (
                reader.LocalName == "hlinkHover"
                || !string.IsNullOrEmpty(reader.GetAttribute("action"))
                || reader.GetAttribute(
                    "schemaLocation",
                    "http://www.w3.org/2001/XMLSchema-instance"
                )
                    is not null
                || reader.GetAttribute(
                    "noNamespaceSchemaLocation",
                    "http://www.w3.org/2001/XMLSchema-instance"
                )
                    is not null
            )
            {
                throw new TemplatePackageException();
            }
            if (!IsWord(reader.NamespaceURI))
            {
                continue;
            }
            if (
                reader.LocalName
                is "altChunk"
                    or "object"
                    or "control"
                    or "dataBinding"
                    or "subDoc"
                    or "attachedTemplate"
                    or "mailMerge"
                    or "attachedSchema"
                    or "saveThroughXslt"
            )
            {
                throw new TemplatePackageException();
            }
            if (reader.LocalName == "fldSimple")
            {
                CheckField(WordAttribute(reader, "instr"));
            }
            else if (reader.LocalName == "fldChar")
            {
                switch (WordAttribute(reader, "fldCharType"))
                {
                    case "begin":
                        if (fields.Count >= limits.Depth)
                        {
                            throw new TemplatePackageException();
                        }
                        fields.Push(new());
                        break;
                    case "separate":
                        if (fields.Count == 0)
                        {
                            throw new TemplatePackageException();
                        }
                        CheckField(fields.Peek().ToString());
                        break;
                    case "end":
                        if (fields.Count == 0)
                        {
                            throw new TemplatePackageException();
                        }
                        CheckField(fields.Pop().ToString());
                        break;
                    default:
                        throw new TemplatePackageException();
                }
            }
            else if (reader.LocalName is "instrText" or "delInstrText")
            {
                if (fields.Count == 0)
                {
                    throw new TemplatePackageException();
                }
                var text = ReadInstruction(reader);
                foreach (var field in fields)
                {
                    if (field.Length + text.Length > 4096)
                    {
                        throw new TemplatePackageException();
                    }
                    field.Append(text);
                }
            }
        }
        if (!root || fields.Count != 0)
        {
            throw new TemplatePackageException();
        }
    }

    private static string ReadInstruction(XmlReader reader)
    {
        using var subtree = reader.ReadSubtree();
        _ = subtree.Read();
        var text = new StringBuilder();
        while (subtree.Read())
        {
            if (subtree.NodeType is XmlNodeType.Element or XmlNodeType.ProcessingInstruction)
            {
                throw new TemplatePackageException();
            }
            if (
                subtree.NodeType
                is XmlNodeType.Text
                    or XmlNodeType.CDATA
                    or XmlNodeType.Whitespace
                    or XmlNodeType.SignificantWhitespace
            )
            {
                if (text.Length + subtree.Value.Length > 4096)
                {
                    throw new TemplatePackageException();
                }
                text.Append(subtree.Value);
            }
        }
        return text.ToString();
    }

    private void AddRelationship(string name, string type, string target, string? mode)
    {
        var owner = Owner(name);
        var kind =
            type.StartsWith(RelBase, StringComparison.Ordinal) ? type[RelBase.Length..]
            : type.StartsWith(
                "http://purl.oclc.org/ooxml/officeDocument/relationships/",
                StringComparison.Ordinal
            )
                ? type["http://purl.oclc.org/ooxml/officeDocument/relationships/".Length..]
            : type
            == "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties"
                ? "core-properties"
            : type
            == "http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail"
                ? "thumbnail"
            : "";
        if (mode == "External")
        {
            if (owner.Length == 0 || kind != "hyperlink" || !SafeHyperlink(target))
            {
                throw new TemplatePackageException();
            }
            relationships.Add((owner, "hyperlink-external", ""));
        }
        else
        {
            if (mode is not (null or "Internal"))
            {
                throw new TemplatePackageException();
            }
            relationships.Add((owner, kind, Resolve(owner, target, kind == "hyperlink")));
        }
    }

    private static string Owner(string name)
    {
        if (name == "_rels/.rels")
        {
            return "";
        }
        var index = name.LastIndexOf("/_rels/", StringComparison.Ordinal);
        if (index < 0 || !name.EndsWith(".rels", StringComparison.Ordinal))
        {
            throw new TemplatePackageException();
        }
        return name[..index] + "/" + name[(index + 7)..^5];
    }

    private static string Resolve(string owner, string target, bool fragmentAllowed)
    {
        if (
            target.Length > 2048
            || target.StartsWith("//", StringComparison.Ordinal)
            || target.IndexOfAny(['\\', ':', '%', '?']) >= 0
            || target.Any(char.IsWhiteSpace)
        )
        {
            throw new TemplatePackageException();
        }
        var split = target.Split('#');
        if (split.Length > 2 || (split.Length == 2 && !fragmentAllowed))
        {
            throw new TemplatePackageException();
        }
        var path = split[0];
        if (path.Length == 0)
        {
            return owner;
        }
        List<string> parts = path.StartsWith('/') ? [] : owner.Split('/').SkipLast(1).ToList();
        foreach (var segment in path.TrimStart('/').Split('/'))
        {
            if (segment == ".")
            {
                continue;
            }
            if (segment == "..")
            {
                if (parts.Count == 0)
                {
                    throw new TemplatePackageException();
                }
                parts.RemoveAt(parts.Count - 1);
            }
            else
            {
                if (!ValidName(segment))
                {
                    throw new TemplatePackageException();
                }
                parts.Add(segment);
            }
        }
        return string.Join('/', parts);
    }

    internal static bool ValidName(string name) =>
        name.Length is > 0 and <= 1024
        && !name.StartsWith('/')
        && !name.EndsWith('/')
        && name.All(c =>
            char.IsAsciiLetterOrDigit(c) || c is '_' or '-' or '.' or '/' or '[' or ']'
        )
        && name.Split('/')
            .All(segment =>
                segment.Length != 0 && segment is not ("." or "..") && !segment.EndsWith('.')
            );

    private static string Attribute(XmlReader reader, string name)
    {
        var value = reader.GetAttribute(name);
        if (string.IsNullOrWhiteSpace(value) || value.Length > 2048)
        {
            throw new TemplatePackageException();
        }
        return value;
    }

    private static string WordAttribute(XmlReader reader, string name) =>
        reader.GetAttribute(name, WordNs)
        ?? reader.GetAttribute(name, StrictWordNs)
        ?? throw new TemplatePackageException();

    private static bool IsWord(string ns) => ns is WordNs or StrictWordNs;

    private static void CheckField(string instruction)
    {
        if (
            instruction.Length > 4096
            || instruction.Any(c => char.IsControl(c) && !char.IsWhiteSpace(c))
        )
        {
            throw new TemplatePackageException();
        }
        var tokens = instruction.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        if (tokens.Length == 0 || tokens[0].ToUpperInvariant() is not ("PAGE" or "NUMPAGES"))
        {
            throw new TemplatePackageException();
        }
        // Only presentation switches are accepted; never interpret field instructions or addresses.
        for (var i = 1; i < tokens.Length; i++)
        {
            if (
                tokens[i] == "\\*"
                && i + 1 < tokens.Length
                && tokens[i + 1] is "MERGEFORMAT" or "Arabic" or "ROMAN" or "roman"
            )
            {
                i++;
            }
            else
            {
                throw new TemplatePackageException();
            }
        }
    }

    private static bool SafeHyperlink(string target) =>
        target.Length <= 2048
        && !target.Any(c => char.IsControl(c) || char.IsWhiteSpace(c) || c == '\\')
        && Uri.TryCreate(target, UriKind.Absolute, out var uri)
        && uri.IsWellFormedOriginalString()
        && uri.Scheme is "https" or "http"
        && uri.UserInfo.Length == 0
        && uri.Host.Length != 0;

    private static bool AllowedXmlType(string type) =>
        type
            is "application/xml"
                or "application/vnd.openxmlformats-package.core-properties+xml"
                or "application/vnd.openxmlformats-officedocument.extended-properties+xml"
                or "application/vnd.openxmlformats-officedocument.custom-properties+xml"
                or "application/vnd.openxmlformats-officedocument.theme+xml"
        || XmlKinds.Any(kind => type == WordType + kind + "+xml");

    private static string? ExpectedType(string name)
    {
        if (name.EndsWith(".rels", StringComparison.Ordinal))
        {
            _ = Owner(name);
            return "application/vnd.openxmlformats-package.relationships+xml";
        }
        if (
            name.StartsWith("word/media/", StringComparison.Ordinal)
            || name.StartsWith("docProps/thumbnail.", StringComparison.Ordinal)
        )
        {
            return Path.GetExtension(name) switch
            {
                ".png" => "image/png",
                ".jpg" or ".jpeg" => "image/jpeg",
                _ => null,
            };
        }
        return name switch
        {
            "word/document.xml" => WordType + "document.main+xml",
            "word/styles.xml" => WordType + "styles+xml",
            "word/settings.xml" => WordType + "settings+xml",
            "word/numbering.xml" => WordType + "numbering+xml",
            "word/fontTable.xml" => WordType + "fontTable+xml",
            "word/webSettings.xml" => WordType + "webSettings+xml",
            "word/footnotes.xml" => WordType + "footnotes+xml",
            "word/endnotes.xml" => WordType + "endnotes+xml",
            "word/comments.xml" => WordType + "comments+xml",
            "docProps/core.xml" => "application/vnd.openxmlformats-package.core-properties+xml",
            _ when CorePart(name) => "application/vnd.openxmlformats-package.core-properties+xml",
            "docProps/app.xml" =>
                "application/vnd.openxmlformats-officedocument.extended-properties+xml",
            "docProps/custom.xml" =>
                "application/vnd.openxmlformats-officedocument.custom-properties+xml",
            _ when name.StartsWith("word/header", StringComparison.Ordinal)
                    && NumberedXml(name, "word/header") => WordType + "header+xml",
            _ when name.StartsWith("word/footer", StringComparison.Ordinal)
                    && NumberedXml(name, "word/footer") => WordType + "footer+xml",
            _ when name.StartsWith("word/theme/theme", StringComparison.Ordinal)
                    && NumberedXml(name, "word/theme/theme") =>
                "application/vnd.openxmlformats-officedocument.theme+xml",
            _ => null,
        };
    }

    private static bool CorePart(string name)
    {
        const string prefix = "package/services/metadata/core-properties/";
        return name.StartsWith(prefix, StringComparison.Ordinal)
            && name.EndsWith(".psmdcp", StringComparison.Ordinal)
            && Guid.TryParseExact(name[prefix.Length..^7], "N", out _);
    }

    private static bool CorrectRoot(string name, string local, string ns)
    {
        if (name == "docProps/core.xml" || CorePart(name))
        {
            return local == "coreProperties"
                && ns == "http://schemas.openxmlformats.org/package/2006/metadata/core-properties";
        }
        if (name is "docProps/app.xml" or "docProps/custom.xml")
        {
            var part = name == "docProps/app.xml" ? "extended-properties" : "custom-properties";
            return local == "Properties"
                && ns == "http://schemas.openxmlformats.org/officeDocument/2006/" + part;
        }
        if (name.StartsWith("word/theme/theme", StringComparison.Ordinal))
        {
            return local == "theme"
                && ns
                    is "http://schemas.openxmlformats.org/drawingml/2006/main"
                        or "http://purl.oclc.org/ooxml/drawingml/main";
        }
        var expected = name switch
        {
            "word/document.xml" => "document",
            "word/styles.xml" => "styles",
            "word/settings.xml" => "settings",
            "word/numbering.xml" => "numbering",
            "word/fontTable.xml" => "fonts",
            "word/webSettings.xml" => "webSettings",
            "word/footnotes.xml" => "footnotes",
            "word/endnotes.xml" => "endnotes",
            "word/comments.xml" => "comments",
            _ when name.StartsWith("word/header", StringComparison.Ordinal) => "hdr",
            _ when name.StartsWith("word/footer", StringComparison.Ordinal) => "ftr",
            _ => null,
        };
        return local == expected && IsWord(ns);
    }

    private static bool NumberedXml(string name, string prefix) =>
        name.EndsWith(".xml", StringComparison.Ordinal)
        && name.AsSpan(prefix.Length, name.Length - prefix.Length - 4)
            .IndexOfAnyExceptInRange('0', '9') < 0;

    private static bool Matches(string kind, string target) =>
        kind switch
        {
            "officeDocument" => target == "word/document.xml",
            "styles" => target == "word/styles.xml",
            "numbering" => target == "word/numbering.xml",
            "settings" => target == "word/settings.xml",
            "fontTable" => target == "word/fontTable.xml",
            "webSettings" => target == "word/webSettings.xml",
            "footnotes" => target == "word/footnotes.xml",
            "endnotes" => target == "word/endnotes.xml",
            "comments" => target == "word/comments.xml",
            "theme" => target.StartsWith("word/theme/theme", StringComparison.Ordinal),
            "header" => target.StartsWith("word/header", StringComparison.Ordinal),
            "footer" => target.StartsWith("word/footer", StringComparison.Ordinal),
            "core-properties" => target == "docProps/core.xml" || CorePart(target),
            "extended-properties" => target == "docProps/app.xml",
            "custom-properties" => target == "docProps/custom.xml",
            "thumbnail" => target.StartsWith("docProps/thumbnail.", StringComparison.Ordinal),
            "image" => target.StartsWith("word/media/", StringComparison.Ordinal),
            "hyperlink" => target.StartsWith("word/", StringComparison.Ordinal)
                && target.EndsWith(".xml", StringComparison.Ordinal),
            _ => false,
        };
}
