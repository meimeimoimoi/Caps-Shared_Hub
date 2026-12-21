"""Bounded text extraction for uploaded DOCX files; no filesystem or network access."""

import io
import re
import xml.etree.ElementTree as ET
import zipfile
import zlib

MAX_ARCHIVE_BYTES = 20 * 1024 * 1024
MAX_ENTRIES = 256
MAX_ENTRY_NAME_BYTES = 1024
MAX_XML_BYTES = 2 * 1024 * 1024
MAX_TOTAL_XML_BYTES = 10 * 1024 * 1024
MAX_COMPRESSION_RATIO = 100
MAX_XML_DEPTH = 64
MAX_XML_ELEMENTS = 100_000
MAX_TEXT_CHARS = 1_000_000

_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_UNSAFE_XML = re.compile(br"<!\s*(?:DOCTYPE|ENTITY)\b", re.IGNORECASE)


class _XmlPolicyError(ValueError):
    """A fixed safety-policy failure that must survive XML error normalization."""


class _BoundedTreeBuilder(ET.TreeBuilder):
    def __init__(self):
        super().__init__()
        self.depth = 0
        self.elements = 0

    def start(self, tag, attrs):
        self.depth += 1
        self.elements += 1
        if self.depth > MAX_XML_DEPTH or self.elements > MAX_XML_ELEMENTS:
            raise _XmlPolicyError("DOCX_XML_STRUCTURE_LIMIT")
        return super().start(tag, attrs)

    def end(self, tag):
        element = super().end(tag)
        self.depth -= 1
        return element

    def doctype(self, name, pubid, system):
        raise _XmlPolicyError("DOCX_UNSAFE_XML")


def _document_xml(package: zipfile.ZipFile) -> bytes:
    infos = package.infolist()
    if len(infos) > MAX_ENTRIES:
        raise ValueError("DOCX_ENTRY_LIMIT")
    seen = set()
    total_xml = 0
    document = None
    for info in infos:
        name = info.orig_filename
        parts = name.rstrip("/").split("/")
        if (
            not name
            or len(name.encode("utf-8")) > MAX_ENTRY_NAME_BYTES
            or "\x00" in name
            or "\\" in name
            or name.startswith("/")
            or ":" in parts[0]
            or any(part in ("", ".", "..") for part in parts)
            or name.casefold() in seen
        ):
            raise ValueError("DOCX_INVALID_ENTRY")
        seen.add(name.casefold())
        if info.flag_bits & 1 or info.compress_type not in (
            zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED
        ):
            raise ValueError("DOCX_UNSUPPORTED_ENTRY")
        if name.lower().endswith(".xml"):
            total_xml += info.file_size
            if (
                info.file_size > MAX_XML_BYTES
                or total_xml > MAX_TOTAL_XML_BYTES
                or info.file_size / max(info.compress_size, 1) > MAX_COMPRESSION_RATIO
            ):
                raise ValueError("DOCX_XML_SIZE_LIMIT")
        if name == "word/document.xml":
            document = info
    if document is None:
        raise ValueError("DOCX_DOCUMENT_MISSING")
    with package.open(document) as stream:
        raw = stream.read(MAX_XML_BYTES + 1)
    if len(raw) > MAX_XML_BYTES or len(raw) != document.file_size:
        raise ValueError("DOCX_XML_SIZE_LIMIT")
    return raw


def docx_text(content: bytes) -> str:
    """Extract paragraph text or reject the file; never silently truncate it."""
    if not content or len(content) > MAX_ARCHIVE_BYTES:
        raise ValueError("DOCX_ARCHIVE_SIZE_LIMIT")
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as package:
            raw = _document_xml(package)
    except (zipfile.BadZipFile, RuntimeError, NotImplementedError, UnicodeError, EOFError, zlib.error):
        raise ValueError("DOCX_INVALID_ARCHIVE") from None

    # NUL removal also exposes declarations in UTF-16/32 before the XML parser runs.
    if _UNSAFE_XML.search(raw.replace(b"\x00", b"")):
        raise ValueError("DOCX_UNSAFE_XML")
    try:
        root = ET.fromstring(raw, parser=ET.XMLParser(target=_BoundedTreeBuilder()))
    except _XmlPolicyError:
        raise
    except (ET.ParseError, ValueError, LookupError):
        raise ValueError("DOCX_INVALID_XML") from None

    lines = []
    text_chars = 0
    for paragraph in root.iter(_W + "p"):
        if lines:
            text_chars += 1
        parts = []
        for node in paragraph.iter():
            text = None
            if node.tag == _W + "t":
                text = node.text or ""
            elif node.tag == _W + "tab":
                text = "\t"
            elif node.tag in (_W + "br", _W + "cr"):
                text = "\n"
            if text is not None:
                text_chars += len(text)
                if text_chars > MAX_TEXT_CHARS:
                    raise ValueError("DOCX_TEXT_LIMIT")
                parts.append(text)
        if text_chars > MAX_TEXT_CHARS:
            raise ValueError("DOCX_TEXT_LIMIT")
        lines.append("".join(parts))
    return "\n".join(lines)
