"""Single append writer on the archive host, with private access to SeaweedFS Filer."""

import argparse
from contextlib import closing
from datetime import datetime
import hashlib
import hmac
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import logging
import os
import re
import sqlite3
import threading
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener
from uuid import UUID


UUID_PATTERN = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
ENTRY_ROUTE = re.compile(rf"/entries/({UUID_PATTERN})/({UUID_PATTERN})")
PAYLOAD_LIMIT = 4096
FIELDS = {"caseId", "eventId", "actorId", "fileId", "at", "outcome", "copy"}
LOCKS = tuple(threading.Lock() for _ in range(64))


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


FILER_CLIENT = build_opener(ProxyHandler({}), NoRedirect())


def filer_request(origin, path, payload=None, listing=False):
    request = Request(origin + path, headers={"Accept": "application/json"} if listing else {})
    if payload is not None:
        request = Request(origin + path + "?fsync=true", payload, method="PUT",
                          headers={"Content-Type": "application/json"})
    limit = 256 * 1024 if listing else PAYLOAD_LIMIT
    with FILER_CLIENT.open(request, timeout=5) as response:
        result = response.read(limit + 1)
        if len(result) > limit:
            raise URLError("Unexpected archive response size")
        return result


def object_path(case_id, event_id):
    return f"/fix-07/dispute-audit/{case_id}/{event_id}.json"


def read_case(origin, case_id):
    prefix = f"/fix-07/dispute-audit/{case_id}/"
    cursor = ""
    while True:
        listing = json.loads(filer_request(origin, f"{prefix}?limit=16&lastFileName={cursor}", listing=True))
        for entry in listing.get("Entries") or []:
            path = entry.get("FullPath", "")
            if re.fullmatch(re.escape(prefix) + UUID_PATTERN + r"\.json", path):
                yield json.loads(filer_request(origin, path))
        if not listing.get("ShouldDisplayLoadMore"):
            return
        next_cursor = listing.get("LastFileName", "")
        if next_cursor <= cursor or not re.fullmatch(UUID_PATTERN + r"\.json", next_cursor):
            raise ValueError("Invalid Filer directory cursor")
        cursor = next_cursor


def validate_payload(raw, case_id, event_id):
    payload = json.loads(raw)
    if not isinstance(payload, dict) or set(payload) != FIELDS:
        raise ValueError("Unexpected archive fields")
    if payload["caseId"] != case_id or payload["eventId"] != event_id:
        raise ValueError("Archive identifiers do not match")
    for name in ("actorId", "fileId"):
        value = payload[name]
        if value is not None and (not isinstance(value, str) or not re.fullmatch(UUID_PATTERN, value)):
            raise ValueError("Invalid identifier")
    at, outcome, copy = payload["at"], payload["outcome"], payload["copy"]
    if not isinstance(at, str) or datetime.fromisoformat(at).utcoffset() is None:
        raise ValueError("Invalid timestamp")
    if not isinstance(outcome, str) or not re.fullmatch(r"[A-Z_]{1,48}", outcome):
        raise ValueError("Invalid outcome")
    if copy not in (None, "ORIGINAL", "REDACTED"):
        raise ValueError("Invalid copy type")
    return json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("ascii")


def reserve_event(index, case_id, event_id, payload):
    digest = hashlib.sha256(payload).digest()
    with closing(sqlite3.connect(index)) as db, db:
        db.execute("INSERT OR IGNORE INTO entries VALUES (?, ?, ?)", (event_id, case_id, digest))
        recorded = db.execute("SELECT case_id, digest FROM entries WHERE id = ?", (event_id,)).fetchone()
    return recorded == (case_id, digest)


def append(origin, index, case_id, event_id, payload):
    path = object_path(case_id, event_id)
    lock = LOCKS[UUID(event_id).int % len(LOCKS)]
    with lock:
        if not reserve_event(index, case_id, event_id, payload):
            return HTTPStatus.CONFLICT
        try:
            existing = filer_request(origin, path)
        except HTTPError as error:
            if error.code != HTTPStatus.NOT_FOUND:
                raise
            filer_request(origin, path, payload)
            return HTTPStatus.CREATED
        return HTTPStatus.NO_CONTENT if existing == payload else HTTPStatus.CONFLICT


class ArchiveHandler(BaseHTTPRequestHandler):
    def setup(self):
        self.request.settimeout(8)
        super().setup()

    def log_message(self, format, *args):
        # Access logs omit paths, tokens and payloads.
        pass

    def reply(self, status):
        self.send_response(status)
        self.send_header("Content-Length", "0")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()

    def do_POST(self):
        if not hmac.compare_digest(self.headers.get("Authorization", "").encode(), self.server.authorization):
            self.reply(HTTPStatus.UNAUTHORIZED)
            return
        route = ENTRY_ROUTE.fullmatch(self.path)
        if route is None:
            self.reply(HTTPStatus.NOT_FOUND)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if self.headers.get("Transfer-Encoding") or not 0 < length <= PAYLOAD_LIMIT:
                raise ValueError("Invalid payload length")
            raw = self.rfile.read(length)
            if len(raw) != length:
                raise ValueError("Incomplete payload")
            payload = validate_payload(raw, *route.groups())
        except (ValueError, TimeoutError):
            self.reply(HTTPStatus.BAD_REQUEST)
            return
        try:
            self.reply(append(self.server.filer_url, self.server.index, *route.groups(), payload))
        except (URLError, TimeoutError, sqlite3.Error) as error:
            logging.error("Dispute audit archive storage failure (%s)", type(error).__name__)
            self.reply(HTTPStatus.SERVICE_UNAVAILABLE)

    def reject_non_append(self):
        self.reply(HTTPStatus.METHOD_NOT_ALLOWED)

    do_GET = do_HEAD = do_DELETE = do_PUT = do_PATCH = reject_non_append


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--filer-url", default="http://127.0.0.1:8888")
    commands = parser.add_subparsers(dest="command", required=True)
    serve = commands.add_parser("serve", help="Listen on loopback behind the archive host TLS proxy")
    serve.add_argument("--port", type=int, default=8765)
    serve.add_argument("--index", required=True, help="Persistent SQLite index of event IDs and payload digests")
    read = commands.add_parser("read", help="Read a case or a single record locally on the archive host")
    read.add_argument("case_id", type=UUID)
    read.add_argument("event_id", type=UUID, nargs="?")
    args = parser.parse_args()
    origin = args.filer_url.rstrip("/")
    if args.command == "read":
        if args.event_id is not None:
            print(filer_request(origin, object_path(args.case_id, args.event_id)).decode("ascii"))
        else:
            for entry in read_case(origin, args.case_id):
                print(json.dumps(entry, separators=(",", ":")))
        return
    key = os.environ.get("DISPUTE_AUDIT_ARCHIVE_WRITE_KEY", "")
    if len(key) < 32 or not key.isascii():
        parser.error("Set DISPUTE_AUDIT_ARCHIVE_WRITE_KEY to a random ASCII secret of at least 32 characters")
    with closing(sqlite3.connect(args.index)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS entries (id TEXT PRIMARY KEY, case_id TEXT NOT NULL, digest BLOB NOT NULL)")
    with ThreadingHTTPServer(("127.0.0.1", args.port), ArchiveHandler) as server:
        server.authorization = ("Bearer " + key).encode("ascii")
        server.filer_url = origin
        server.index = args.index
        server.serve_forever()


if __name__ == "__main__":
    main()
