"""Small synthetic DOCX fixtures; no worker settings, files, OCR or services are loaded."""

import io
import struct
import sys
import warnings
import zipfile
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src import docx_reader as reader  # noqa: E402


def xml(text="Fixture"):
    return (
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f'<w:body><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:body></w:document>'
    ).encode()


def archive(entries=None, compression=zipfile.ZIP_STORED):
    result = io.BytesIO()
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", UserWarning)
        with zipfile.ZipFile(result, "w", compression=compression) as package:
            for name, content in (entries if entries is not None else [("word/document.xml", xml())]):
                package.writestr(name, content)
    return result.getvalue()


def no_entry_read(monkeypatch):
    def forbidden(*args, **kwargs):
        raise AssertionError("Archive entry was opened before metadata rejection")
    monkeypatch.setattr(zipfile.ZipFile, "open", forbidden)


def test_valid_docx_preserves_unicode_runs_tables_and_breaks():
    body = (
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        '<w:body><w:p><w:r><w:t>Điều 1.</w:t><w:tab/><w:t> Demo</w:t>'
        '<w:br/><w:t>Second</w:t><w:cr/><w:t>Third</w:t></w:r></w:p>'
        '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Cell</w:t></w:r></w:p>'
        '</w:tc></w:tr></w:tbl></w:body></w:document>'
    ).encode()
    assert reader.docx_text(archive([("word/", b""), ("word/document.xml", body)])) == (
        "Điều 1.\t Demo\nSecond\nThird\nCell"
    )


def test_valid_deflated_document():
    assert reader.docx_text(archive(compression=zipfile.ZIP_DEFLATED)) == "Fixture"


def test_valid_utf16_document():
    body = ('<?xml version="1.0" encoding="UTF-16"?>' + xml("Demo").decode()).encode("utf-16")
    assert reader.docx_text(archive([("word/document.xml", body)])) == "Demo"


@pytest.mark.parametrize("name", [
    "../outside.xml", "/absolute.xml", "C:/drive.xml", "word\\entry.xml",
    "word//entry.xml", "word/./entry.xml", "word/../entry.xml",
])
def test_unsafe_entry_names_rejected_before_read(monkeypatch, name):
    stored_name = name.replace("\\", "/")
    content = archive([("word/document.xml", xml()), (stored_name, b"x")])
    # Windows ZipInfo normalizes backslashes while writing, so patch both headers.
    if stored_name != name:
        content = content.replace(stored_name.encode(), name.encode())
    no_entry_read(monkeypatch)
    with pytest.raises(ValueError, match="DOCX_INVALID_ENTRY"):
        reader.docx_text(content)


def test_null_in_original_entry_name_rejected(monkeypatch):
    content = archive([("word/document.xml", xml()), ("word/n0.xml", b"x")])
    content = content.replace(b"word/n0.xml", b"word/n\x00.xml")
    no_entry_read(monkeypatch)
    with pytest.raises(ValueError, match="DOCX_INVALID_ENTRY"):
        reader.docx_text(content)


@pytest.mark.parametrize("duplicate", ["word/document.xml", "WORD/DOCUMENT.XML"])
def test_duplicate_or_case_aliased_entries_rejected(monkeypatch, duplicate):
    content = archive([("word/document.xml", xml()), (duplicate, xml("Other"))])
    no_entry_read(monkeypatch)
    with pytest.raises(ValueError, match="DOCX_INVALID_ENTRY"):
        reader.docx_text(content)


def test_entry_name_length_rejected(monkeypatch):
    content = archive([("word/document.xml", xml()), ("word/long.xml", b"x")])
    monkeypatch.setattr(reader, "MAX_ENTRY_NAME_BYTES", len("word/document.xml") - 1)
    no_entry_read(monkeypatch)
    with pytest.raises(ValueError, match="DOCX_INVALID_ENTRY"):
        reader.docx_text(content)


def test_archive_byte_limit_precedes_zip_open(monkeypatch):
    content = archive()
    monkeypatch.setattr(reader, "MAX_ARCHIVE_BYTES", len(content) - 1)
    monkeypatch.setattr(zipfile, "ZipFile", lambda *_: pytest.fail("Zip opened"))
    with pytest.raises(ValueError, match="DOCX_ARCHIVE_SIZE_LIMIT"):
        reader.docx_text(content)


def test_entry_count_rejected_before_read(monkeypatch):
    content = archive([("word/document.xml", xml()), ("word/styles.xml", b"<s/>")])
    monkeypatch.setattr(reader, "MAX_ENTRIES", 1)
    no_entry_read(monkeypatch)
    with pytest.raises(ValueError, match="DOCX_ENTRY_LIMIT"):
        reader.docx_text(content)


def test_xml_byte_limit_precedes_decompression(monkeypatch):
    content = archive()
    monkeypatch.setattr(reader, "MAX_XML_BYTES", len(xml()) - 1)
    no_entry_read(monkeypatch)
    with pytest.raises(ValueError, match="DOCX_XML_SIZE_LIMIT"):
        reader.docx_text(content)


def test_total_xml_budget_includes_parts_not_extracted(monkeypatch):
    content = archive([("word/document.xml", xml()), ("word/styles.xml", xml())])
    monkeypatch.setattr(reader, "MAX_TOTAL_XML_BYTES", len(xml()) * 2 - 1)
    no_entry_read(monkeypatch)
    with pytest.raises(ValueError, match="DOCX_XML_SIZE_LIMIT"):
        reader.docx_text(content)


def test_compression_ratio_rejected_with_small_fixture(monkeypatch):
    content = archive([("word/document.xml", xml("a" * 1000))], zipfile.ZIP_DEFLATED)
    monkeypatch.setattr(reader, "MAX_COMPRESSION_RATIO", 2)
    no_entry_read(monkeypatch)
    with pytest.raises(ValueError, match="DOCX_XML_SIZE_LIMIT"):
        reader.docx_text(content)


def test_encrypted_flag_rejected_before_read(monkeypatch):
    content = bytearray(archive())
    for signature, offset in ((b"PK\x03\x04", 6), (b"PK\x01\x02", 8)):
        position = content.index(signature) + offset
        flags = struct.unpack_from("<H", content, position)[0]
        struct.pack_into("<H", content, position, flags | 1)
    no_entry_read(monkeypatch)
    with pytest.raises(ValueError, match="DOCX_UNSUPPORTED_ENTRY"):
        reader.docx_text(bytes(content))


def test_unsupported_compression_rejected_before_read(monkeypatch):
    content = archive(compression=zipfile.ZIP_BZIP2)
    no_entry_read(monkeypatch)
    with pytest.raises(ValueError, match="DOCX_UNSUPPORTED_ENTRY"):
        reader.docx_text(content)


def test_missing_document_xml_rejected():
    with pytest.raises(ValueError, match="DOCX_DOCUMENT_MISSING"):
        reader.docx_text(archive([]))


@pytest.mark.parametrize("content", [b"", b"not a zip", b"PK\x03\x04broken"])
def test_invalid_archive_is_rejected(content):
    with pytest.raises(ValueError, match="DOCX_(ARCHIVE_SIZE_LIMIT|INVALID_ARCHIVE)"):
        reader.docx_text(content)


def test_crc_error_does_not_expose_filename():
    content = archive().replace(b"Fixture", b"Changed")
    with pytest.raises(ValueError, match="^DOCX_INVALID_ARCHIVE$"):
        reader.docx_text(content)


@pytest.mark.parametrize("encoding", ["utf-8", "utf-16-le", "utf-16-be", "utf-32-le", "utf-32-be"])
def test_dtd_entities_rejected_before_xml_parser(monkeypatch, encoding):
    body = '<!DOCTYPE document [<!ENTITY small "fixture">]>' + xml().decode()
    content = archive([("word/document.xml", body.encode(encoding))])
    monkeypatch.setattr(reader.ET, "fromstring", lambda *_args, **_kw: pytest.fail("DTD reached parser"))
    with pytest.raises(ValueError, match="DOCX_UNSAFE_XML"):
        reader.docx_text(content)


def test_parser_target_independently_rejects_doctype():
    with pytest.raises(ValueError, match="DOCX_UNSAFE_XML"):
        reader.ET.fromstring("<!DOCTYPE r><r/>", parser=reader.ET.XMLParser(target=reader._BoundedTreeBuilder()))


def test_corrupt_xml_has_fixed_error():
    with pytest.raises(ValueError, match="^DOCX_INVALID_XML$"):
        reader.docx_text(archive([("word/document.xml", b"<unclosed>")]))


def test_unknown_encoding_has_fixed_error_without_echoing_input():
    body = b'<?xml version="1.0" encoding="PRIVATE_FIXTURE_LABEL"?>' + xml()
    with pytest.raises(ValueError, match="^DOCX_INVALID_XML$"):
        reader.docx_text(archive([("word/document.xml", body)]))


@pytest.mark.parametrize("attribute,limit", [("MAX_XML_DEPTH", 4), ("MAX_XML_ELEMENTS", 4)])
def test_tree_complexity_is_bounded_during_parse(monkeypatch, attribute, limit):
    monkeypatch.setattr(reader, attribute, limit)
    with pytest.raises(ValueError, match="DOCX_XML_STRUCTURE_LIMIT"):
        reader.docx_text(archive())


def test_exact_limits_allow_valid_document(monkeypatch):
    content = archive()
    for attribute, value in {
        "MAX_ARCHIVE_BYTES": len(content), "MAX_ENTRIES": 1, "MAX_XML_BYTES": len(xml()),
        "MAX_TOTAL_XML_BYTES": len(xml()), "MAX_COMPRESSION_RATIO": 1,
        "MAX_XML_DEPTH": 5, "MAX_XML_ELEMENTS": 5, "MAX_TEXT_CHARS": len("Fixture"),
    }.items():
        monkeypatch.setattr(reader, attribute, value)
    assert reader.docx_text(content) == "Fixture"


def test_output_limit_rejects_instead_of_truncating(monkeypatch):
    monkeypatch.setattr(reader, "MAX_TEXT_CHARS", len("Fixture") - 1)
    with pytest.raises(ValueError, match="DOCX_TEXT_LIMIT"):
        reader.docx_text(archive())


def test_paragraph_separators_count_toward_output_limit(monkeypatch):
    content = archive([("word/document.xml", xml("").replace(b"</w:body>", b"<w:p/></w:body>"))])
    monkeypatch.setattr(reader, "MAX_TEXT_CHARS", 0)
    with pytest.raises(ValueError, match="DOCX_TEXT_LIMIT"):
        reader.docx_text(content)


@pytest.mark.parametrize("declared_size,payload", [(8, b"a" * 100), (8, b"abc")])
def test_read_is_bounded_even_with_incorrect_metadata(monkeypatch, declared_size, payload):
    reads = []
    info = zipfile.ZipInfo("word/document.xml")
    info.file_size = info.compress_size = declared_size

    class Stream(io.BytesIO):
        def read(self, size=-1):
            reads.append(size)
            return super().read(size)

    class Package:
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def infolist(self): return [info]
        def open(self, *_): return Stream(payload)

    monkeypatch.setattr(reader, "MAX_XML_BYTES", 16)
    monkeypatch.setattr(zipfile, "ZipFile", lambda *_: Package())
    with pytest.raises(ValueError, match="DOCX_XML_SIZE_LIMIT"):
        reader.docx_text(b"fixture")
    assert reads == [17]
