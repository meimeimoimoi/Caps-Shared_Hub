"""Stage official ClamAV definitions and publish a verified local scanner generation."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import socket
import struct
import subprocess
import tempfile
import time


def request(port, command, payload=b""):
    with socket.create_connection(("127.0.0.1", port), timeout=5) as client:
        if payload:
            command += struct.pack("!I", len(payload)) + payload + bytes(4)
        client.sendall(command)
        response = bytearray()
        while len(response) < 512:
            byte = client.recv(1)
            if byte == b"\0":
                return bytes(response)
            if not byte:
                break
            response.extend(byte)
    raise ValueError("Incomplete scanner response")


def database_revision(directory):
    digest = hashlib.sha256()
    databases = sorted(p for p in directory.iterdir() if p.suffix in (".cvd", ".cld", ".ndb"))
    if not databases:
        raise ValueError("Missing signature database")
    for database in databases:
        if database.is_symlink() or not database.is_file():
            raise ValueError("Signature database must be a regular file")
        digest.update(database.name.encode("ascii") + b"\0")
        with database.open("rb") as stream:
            digest.update(hashlib.file_digest(stream, "sha256").digest())
    return digest.hexdigest()


def stage(candidate):
    # A staged directory must never be the directory mounted by a live scanner.
    candidate.mkdir(parents=False, exist_ok=False)
    with tempfile.TemporaryDirectory(prefix="caps-freshclam-") as temp:
        config = Path(temp) / "freshclam.conf"
        config.write_text(
            "DatabaseMirror database.clamav.net\nScriptedUpdates no\n"
            "TestDatabases yes\nConnectTimeout 15\nReceiveTimeout 60\n",
            encoding="ascii", newline="\n",
        )
        subprocess.run(
            ["freshclam", f"--config-file={config}", f"--datadir={candidate.resolve()}"],
            check=True, timeout=600,
        )
    receipt = {"revision": database_revision(candidate), "checked": int(time.time())}
    (candidate / "freshclam-receipt.json").write_text(json.dumps(receipt), encoding="ascii")


def validate_candidate(candidate, port, fixture_marker):
    version = request(port, b"zVERSION\0")
    if not version.startswith(b"ClamAV "):
        raise ValueError("Unrecognized scanner version")
    if request(port, b"zINSTREAM\0", b"ordinary synthetic document") != b"stream: OK":
        raise ValueError("Candidate rejected the benign fixture")
    revision = database_revision(candidate)
    now = int(time.time())
    if fixture_marker is not None:
        result = request(port, b"zINSTREAM\0", fixture_marker)
        if not result.startswith(b"stream: ") or not result.endswith(b" FOUND"):
            raise ValueError("Candidate did not load the fixture signature")
        return now, now, revision, version.decode("ascii")

    receipt = json.loads((candidate / "freshclam-receipt.json").read_text(encoding="ascii"))
    checked = receipt["checked"]
    if receipt["revision"] != revision or not now - 24 * 3600 <= checked <= now + 300:
        raise ValueError("FreshClam receipt does not match the candidate")
    daily = list(candidate.glob("daily.c[vl]d"))
    if len(daily) != 1:
        raise ValueError("Expected one staged daily signature database")
    with daily[0].open("rb") as stream:
        header = stream.read(512).rstrip(b" \0").decode("ascii").split(":")
    if len(header) != 9 or header[0] != "ClamAV-VDB":
        raise ValueError("Invalid daily signature header")
    published = int(header[-1])
    if not now - 72 * 3600 <= published <= checked or version.split(b"/", 2)[1:2] != [header[2].encode("ascii")]:
        raise ValueError("Candidate is stale or did not load the staged daily database")
    return published, checked, revision, version.decode("ascii")


def publish(candidate, manifest, port, *, require_rescan=False, fixture_marker=None):
    """The caller starts a fresh candidate on a distinct port with a read-only database mount."""
    lock = manifest.with_suffix(manifest.suffix + ".lock")
    with lock.open("x", encoding="ascii"):
        pass
    temp_path = None
    try:
        previous = json.loads(manifest.read_text(encoding="ascii")) if manifest.exists() else None
        if previous and (port == previous["Port"] or previous.get("Fixture", False) != (fixture_marker is not None)):
            raise ValueError("Use a distinct candidate port and keep fixture and official manifests separate")
        published, checked, revision, version = validate_candidate(candidate, port, fixture_marker)
        if previous and published < previous["PublishedAt"]:
            raise ValueError("Refusing an older signature database")
        generation = previous["Generation"] + 1 if previous else 1
        minimum = generation if require_rescan or not previous else previous["MinimumGeneration"]
        state = dict(Port=port, Generation=generation, MinimumGeneration=minimum, PublishedAt=published,
                     CheckedAt=checked, Revision=revision, EngineVersion=version, Fixture=fixture_marker is not None)
        with tempfile.NamedTemporaryFile(dir=manifest.parent, delete=False, mode="w", encoding="ascii") as stream:
            temp_path = Path(stream.name)
            json.dump(state, stream)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp_path, manifest)
        print(f"Scanner generation {generation} active; minimum generation {minimum}.")
    finally:
        if temp_path is not None:
            temp_path.unlink(missing_ok=True)
        lock.unlink()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="mode", required=True)
    modes.add_parser("stage").add_argument("candidate", type=Path)
    promotion = modes.add_parser("publish")
    promotion.add_argument("candidate", type=Path)
    promotion.add_argument("manifest", type=Path)
    promotion.add_argument("port", type=int)
    promotion.add_argument("--require-rescan", action="store_true")
    modes.add_parser("status").add_argument("manifest", type=Path)
    options = parser.parse_args()
    if options.mode == "stage":
        stage(options.candidate)
    elif options.mode == "publish":
        publish(options.candidate, options.manifest, options.port, require_rescan=options.require_rescan)
    else:
        state = json.loads(options.manifest.read_text(encoding="ascii"))
        now = int(time.time())
        published_age = now - state["PublishedAt"]
        check_age = now - state["CheckedAt"]
        if request(state["Port"], b"zPING\0") != b"PONG":
            raise SystemExit("Scanner is unavailable")
        print(f"Scanner generation {state['Generation']}; definition age {published_age}s; last check {check_age}s.")
        if max(published_age, check_age) > 72 * 3600:
            raise SystemExit("Scanner definitions are beyond the maximum age")
        if max(published_age, check_age) > 24 * 3600:
            raise SystemExit("Scanner definitions or source check need attention")


if __name__ == "__main__":
    main()
