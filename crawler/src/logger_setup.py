"""
src/logger_setup.py
====================
Cấu hình logging thống nhất cho toàn bộ project.
Ghi log ra cả console (để theo dõi trực tiếp) và file (để debug sau).
"""

import logging
import os
import sys
from datetime import datetime
from pathlib import Path

import requests


def public_error(exc):
    code = str(exc)
    if code in {"UPLOAD_SIZE_LIMIT", "UPLOAD_ENCODING_NOT_SUPPORTED", "DOCX_UNSAFE_XML",
                "FILE_SCAN_REJECTED", "FILE_SCAN_UNAVAILABLE", "FILE_WORKER_TIMEOUT",
                "FILE_WORKER_UNAVAILABLE", "FILE_WORKER_INPUT_LIMIT", "DOWNLOAD_SIZE_LIMIT",
                "CRAWLER_DESTINATION_DENIED"}:
        return code
    if isinstance(exc, requests.RequestException):
        return "CRAWLER_REQUEST_FAILED"
    return "CRAWLER_PROCESSING_FAILED"


def setup_logger(name: str, log_dir: Path) -> logging.Logger:
    """Tạo logger có tên `name`, ghi ra console + file logs/scraper_YYYYMMDD.log"""

    logger = logging.getLogger(name)

    # Reuse handlers when a module requests the same logger again.
    if logger.handlers:
        return logger

    # Source diagnostics can contain signed URLs, file paths, or page text.
    if os.environ.get("CRAWLER_OPERATIONAL_LOGS") != "0" and name != "worker":
        logger.addHandler(logging.NullHandler())
        logger.propagate = False
        return logger
    logger.setLevel(logging.DEBUG)

    formatter = logging.Formatter(
        fmt="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )

    # --- Console handler (chỉ hiện INFO trở lên cho gọn) ---
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass
    console_handler = logging.StreamHandler(sys.stdout)
    console_handler.setLevel(logging.INFO)
    console_handler.setFormatter(formatter)
    logger.addHandler(console_handler)

    # --- File handler (ghi chi tiết DEBUG để phục vụ debug sau này) ---
    log_dir.mkdir(parents=True, exist_ok=True)
    log_file = log_dir / f"scraper_{datetime.now().strftime('%Y%m%d')}.log"
    file_handler = logging.FileHandler(log_file, encoding="utf-8")
    file_handler.setLevel(logging.DEBUG)
    file_handler.setFormatter(formatter)
    logger.addHandler(file_handler)

    return logger
