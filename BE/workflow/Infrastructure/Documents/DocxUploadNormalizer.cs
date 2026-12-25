using System.IO.Compression;
using System.Xml;
using System.Xml.Linq;

namespace Caps.Workflow.Infrastructure.Documents;

/// <summary>Removes unused Word compatibility parts before the strict package check.</summary>
internal static class DocxUploadNormalizer
{
    private static readonly XNamespace Word =
        "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    private static readonly XNamespace Compatibility =
        "http://schemas.openxmlformats.org/markup-compatibility/2006";
    private static readonly XNamespace Vml = "urn:schemas-microsoft-com:vml";

    internal static byte[] Prepare(byte[] bytes)
    {
        try
        {
            DocxTemplateValidator.Validate(bytes);
            return bytes;
        }
        catch (TemplatePackageException error)
            when (error.Reason
                    is not (TemplateRejection.InvalidFormat or TemplateRejection.SizeLimit)
            )
        {
            // Only the parts handled below may be removed. The result must pass the same validator.
        }

        try
        {
            var normalized = Normalize(bytes);
            DocxTemplateValidator.Validate(normalized);
            return normalized;
        }
        catch (Exception error)
            when (error
                    is InvalidDataException
                        or IOException
                        or XmlException
                        or ArgumentException
                        or OverflowException
            )
        {
            throw new TemplatePackageException();
        }
    }

    private static byte[] Normalize(byte[] bytes)
    {
        var limits = new DocxTemplateLimits();
        if (bytes.Length > limits.ArchiveBytes)
            throw new TemplatePackageException();
        using var source = new ZipArchive(new MemoryStream(bytes, writable: false));
        if (
            source.Entries.Count > limits.Entries
            || source.Entries.Sum(entry => entry.Length) > limits.TotalBytes
        )
        {
            throw new TemplatePackageException();
        }

        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var entry in source.Entries)
        {
            var name = entry.FullName.TrimEnd('/');
            if (
                !DocxTemplateValidator.ValidName(name)
                || !names.Add(name)
                || (entry.ExternalAttributes >> 16 & 0xF000) == 0xA000
            )
            {
                throw new TemplatePackageException();
            }
        }

        var removed = source
            .Entries.Select(entry => entry.FullName)
            .Where(name =>
                name.StartsWith("customXml/", StringComparison.Ordinal)
                || (
                    name.StartsWith("word/fonts/", StringComparison.Ordinal)
                    && name.EndsWith(".odttf", StringComparison.OrdinalIgnoreCase)
                )
            )
            .ToHashSet(StringComparer.Ordinal);

        using var output = new MemoryStream();
        using (var destination = new ZipArchive(output, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var entry in source.Entries)
            {
                var name = entry.FullName;
                if (removed.Contains(name))
                    continue;
                var copy = destination.CreateEntry(name);
                copy.ExternalAttributes = entry.ExternalAttributes;
                using var input = entry.Open();
                using var target = copy.Open();
                if (
                    name
                        is "[Content_Types].xml"
                            or "word/fontTable.xml"
                            or "word/document.xml"
                            or "word/settings.xml"
                    || name.EndsWith(".rels", StringComparison.Ordinal)
                )
                {
                    using var reader = XmlReader.Create(
                        input,
                        new XmlReaderSettings
                        {
                            DtdProcessing = DtdProcessing.Prohibit,
                            MaxCharactersInDocument = limits.XmlBytes,
                        }
                    );
                    var document = XDocument.Load(reader, LoadOptions.PreserveWhitespace);
                    RemoveCompatibilityParts(document, name, removed);
                    document.Save(target, SaveOptions.DisableFormatting);
                }
                else
                {
                    input.CopyTo(target);
                }
            }
        }
        return output.ToArray();
    }

    private static void RemoveCompatibilityParts(
        XDocument document,
        string name,
        HashSet<string> removed
    )
    {
        var root = document.Root ?? throw new TemplatePackageException();
        if (name == "[Content_Types].xml")
        {
            root.Elements()
                .Where(element =>
                    removed.Contains(((string?)element.Attribute("PartName") ?? "").TrimStart('/'))
                    || (
                        removed.Any(part =>
                            part.EndsWith(".odttf", StringComparison.OrdinalIgnoreCase)
                        )
                        && (string?)element.Attribute("Extension") == "odttf"
                    )
                )
                .Remove();
        }
        else if (name.EndsWith(".rels", StringComparison.Ordinal))
        {
            var index = name.LastIndexOf("_rels/", StringComparison.Ordinal);
            if (index < 0)
                throw new TemplatePackageException();
            var directory = name[..index];
            var location = new Uri("https://package.invalid/" + directory);
            root.Elements()
                .Where(element =>
                    element.Attribute("TargetMode") is null
                    && Uri.TryCreate(location, (string?)element.Attribute("Target"), out var target)
                    && target.Host == location.Host
                    && removed.Contains(target.AbsolutePath.TrimStart('/'))
                )
                .Remove();
        }
        else if (
            name == "word/fontTable.xml"
            && removed.Any(part => part.EndsWith(".odttf", StringComparison.OrdinalIgnoreCase))
        )
        {
            root.Elements(Word + "font")
                .Elements()
                .Where(element =>
                    element.Name.Namespace == Word
                    && element.Name.LocalName
                        is "embedRegular"
                            or "embedBold"
                            or "embedItalic"
                            or "embedBoldItalic"
                )
                .Remove();
        }
        else if (name == "word/settings.xml")
        {
            root.Elements(Word + "shapeDefaults").Remove();
        }
        else if (name == "word/document.xml")
        {
            root.Descendants(Compatibility + "Fallback").Where(IsRedundantDrawingFallback).Remove();
        }
    }

    private static bool IsRedundantDrawingFallback(XElement fallback)
    {
        if (fallback.Parent?.Name != Compatibility + "AlternateContent")
            return false;

        var pictures = fallback.Elements().ToArray();
        if (pictures.Length != 1 || pictures[0].Name != Word + "pict")
            return false;

        var shapes = pictures[0].Elements().ToArray();
        if (
            shapes.Length == 0
            || shapes.Any(shape =>
                shape.Name.Namespace != Vml
                || shape.Name.LocalName is not ("rect" or "line" or "shape" or "shapetype")
            )
        )
        {
            return false;
        }

        var choices = fallback.Parent.Elements(Compatibility + "Choice").ToArray();
        return choices.Length == 1
            && choices[0].Elements(Word + "drawing").Any()
            && choices[0]
                .Descendants(Word + "t")
                .Select(text => text.Value)
                .SequenceEqual(fallback.Descendants(Word + "t").Select(text => text.Value));
    }
}
