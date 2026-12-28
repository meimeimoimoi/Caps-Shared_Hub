"""Outbound policy and bounded file writes shared by both public sources."""
import os
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

import requests

MAX_BYTES = 20 * 1024 * 1024
PUBLIC_HOSTS = {"vbpl.vn", "vbpq.mof.gov.vn", "gateway.vbpl.vn"}


def allowed(url):
    try:
        parts = urlsplit(url)
        return (parts.scheme == "https" and parts.hostname in PUBLIC_HOSTS
                and parts.username is None and parts.password is None and parts.port in (None, 443))
    except ValueError:
        return False


class PublicSession(requests.Session):
    def send(self, request, **kwargs):
        # Requests calls send again for each redirect.
        if not allowed(request.url):
            raise ValueError("CRAWLER_DESTINATION_DENIED")
        kwargs["proxies"] = {"https": egress_proxy()}
        return super().send(request, **kwargs)


def egress_proxy():
    return os.environ.get("CRAWLER_EGRESS_PROXY") or "http://127.0.0.1:3128"


def browser_options():
    return {"downloads_path": os.environ.get("CRAWLER_DOWNLOAD_TMP"),
            "proxy": {"server": egress_proxy(), "bypass": "<-loopback>"},
            "args": ["--disable-quic", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"]}


def save_chunks(dest, chunks, limit=MAX_BYTES):
    size = 0
    output = tempfile.NamedTemporaryFile(dir=dest.parent, delete=False)
    path = Path(output.name)
    try:
        with output:
            for chunk in chunks:
                size += len(chunk)
                if size > limit:
                    raise ValueError("DOWNLOAD_SIZE_LIMIT")
                output.write(chunk)
        if not size:
            raise ValueError("DOWNLOAD_EMPTY")
        path.replace(dest)
    finally:
        path.unlink(missing_ok=True)


def save_browser_file(source, dest):
    with Path(source).open("rb") as stream:
        save_chunks(dest, iter(lambda: stream.read(65536), b""))
