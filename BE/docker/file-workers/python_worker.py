"""Offline native parser entrypoint. Image contains only parser code, never application config/secrets."""
import base64
from dataclasses import asdict
import json
import logging
import os
from pathlib import Path
import sys
import types

sys.path.insert(0, "/opt")

MAX_INPUT = 32 * 1024 * 1024


def process_job():
    raw = sys.stdin.buffer.read(MAX_INPUT + 1)
    if len(raw) > MAX_INPUT:
        raise ValueError("INPUT_LIMIT")
    job = json.loads(raw)
    operation = job["operation"]
    data = base64.b64decode(job["data"], validate=True)
    if len(data) > 20 * 1024 * 1024:
        raise ValueError("INPUT_LIMIT")
    opts = job.get("options", {})
    dpi = int(opts.get("OCR_DPI", 200))
    if not 1 <= dpi <= 300:
        raise ValueError("DPI_LIMIT")
    if operation == "ai_extract":
        config = types.ModuleType("app.config")
        config.settings = types.SimpleNamespace(OCR_ENABLED=bool(opts.get("OCR_ENABLED", True)),
            OCR_DPI=dpi, OCR_LANGUAGE=opts.get("OCR_LANGUAGE", "vie+eng"),
            CV_MIN_TEXT_CHARS=int(opts.get("CV_MIN_TEXT_CHARS", 20)),
            OCR_TESSDATA_DIR="/usr/share/tesseract-ocr/5/tessdata")
        if config.settings.OCR_LANGUAGE not in ("vie", "eng", "vie+eng", "eng+vie"):
            raise ValueError("INVALID_LANGUAGE")
        sys.modules["app.config"] = config
        from app.core.document_extractor import extract_document_text
        args = job["arguments"]
        if set(args) - {"max_pages", "ocr_max_pages", "min_text_chars", "max_chars", "allow_docx"}:
            raise ValueError("INVALID_OPTIONS")
        if not (1 <= args["max_pages"] <= 10 and 1 <= args["ocr_max_pages"] <= 5):
            raise ValueError("PAGE_LIMIT")
        if not 0 <= args["min_text_chars"] <= 100000:
            raise ValueError("TEXT_LIMIT")
        if args.get("max_chars") is not None and not 1 <= args["max_chars"] <= 1000000:
            raise ValueError("TEXT_LIMIT")
        result = asdict(extract_document_text(data, **args))
    else:
        config = types.ModuleType("config")
        config.OCR_DPI = dpi
        config.OCR_LANG = "vie"
        config.OCR_MAX_PAGES = min(60, int(opts.get("OCR_MAX_PAGES", 60)))
        config.TESSERACT_CMD = "/usr/bin/tesseract"
        config.LOG_DIR = Path("/work")
        sys.modules["config"] = config
        loggers = types.ModuleType("src.logger_setup")
        loggers.setup_logger = lambda *args: logging.getLogger("file-worker")
        sys.modules["src.logger_setup"] = loggers
        if operation == "crawler_appendix":
            from src.appendix import parse_attachment
            path = Path("/work/attachment")
            path.write_bytes(data)
            result = {"entries": parse_attachment(path)}
        elif operation == "crawler_docx":
            from src.docx_reader import docx_text
            result = {"text": docx_text(data)}
        else:
            path = Path("/work/input.pdf")
            path.write_bytes(data)
            from src.pdf_reader import extract_text_from_pdf
            from src.ocr import ocr_pdf
            if operation == "crawler_pdf_ocr":
                result = {"text": ocr_pdf(str(path))}
            elif operation in ("crawler_pdf", "crawler_pdf_text"):
                text, required = extract_text_from_pdf(str(path))
                if operation == "crawler_pdf" and required and opts.get("OCR_ENABLED", True):
                    text = ocr_pdf(str(path))
                    required = False
                result = {"text": text, "ocr_required": required}
            else:
                raise ValueError("INVALID_OPERATION")
        if operation in ("crawler_docx", "crawler_pdf") and result["text"].strip():
            from src.legal_parser import parse_legal_text
            result["contentJson"] = parse_legal_text(result["text"]).to_content_json()
    return result


def main():
    # Keep library diagnostics out of the protocol stream, including native stdout writes.
    saved = os.dup(1)
    try:
        os.dup2(2, 1)
        result = process_job()
        sys.stdout.flush()
    finally:
        os.dup2(saved, 1)
        os.close(saved)
    output = json.dumps({"ok": True, "result": result}, ensure_ascii=False).encode("utf-8")
    if len(output) > 8 * 1024 * 1024:
        raise ValueError("OUTPUT_LIMIT")
    sys.stdout.buffer.write(output)


if __name__ == "__main__":
    try:
        logging.disable(logging.CRITICAL)
        main()
    except Exception:
        # No native exception, file name, document text or stack trace leaves the worker.
        sys.stdout.write('{"ok":false}')
        sys.exit(1)
