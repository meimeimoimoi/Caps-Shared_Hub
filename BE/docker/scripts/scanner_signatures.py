"""Run the local Windows Defender scanner and publish its verified signature state."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import socket
from socketserver import StreamRequestHandler, TCPServer
import struct
import subprocess
import sys
import tempfile
import time

HOST = "127.0.0.1"
WINDOWS_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
MAX_SIZE = 50 * 1024 * 1024
MAX_AGE = 72 * 3600
VERSION = re.compile(r"Microsoft Defender \d+(?:\.\d+){3}/\d+(?:\.\d+){3}")
OK = b"stream: OK"
FOUND = b"stream: Defender FOUND"
ERROR = b"stream: Defender ERROR"


def powershell(command):
    exe = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    return subprocess.run(
        [str(exe), "-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference='Stop'; " + command],
        capture_output=True, text=True, check=True, timeout=15, creationflags=WINDOWS_NO_WINDOW,
    ).stdout


def defender_state():
    raw = json.loads(powershell(
        "$s=Get-MpComputerStatus; "
        "[pscustomobject]@{Enabled=$s.AntivirusEnabled;Mode=$s.AMRunningMode;"
        "Engine=$s.AMEngineVersion;Signature=$s.AntivirusSignatureVersion;"
        "PublishedAt=([DateTimeOffset]$s.AntivirusSignatureLastUpdated).ToUnixTimeSeconds()}"
        " | ConvertTo-Json -Compress"
    ))
    version = f"Microsoft Defender {raw['Engine']}/{raw['Signature']}"
    published = raw["PublishedAt"]
    if (raw["Enabled"] is not True or raw["Mode"] != "Normal" or not VERSION.fullmatch(version)
            or type(published) is not int or not time.time() - MAX_AGE <= published <= time.time() + 300):
        raise ValueError("Defender protection or signature state is unavailable or stale")
    return version, published


def scanner_executable():
    platform = Path(os.environ["ProgramData"]) / "Microsoft/Windows Defender/Platform"
    executables = sorted(platform.glob("*/MpCmdRun.exe"), reverse=True)
    return next((path for path in executables if path.is_file()),
                Path(os.environ["ProgramFiles"]) / "Windows Defender/MpCmdRun.exe")


def classify_scan(path, exit_code, output):
    clean = f"Scanning {path} found no threats."
    summary = rf"^Scanning {re.escape(str(path))} found [1-9]\d* threats?\.\s*$"
    if (exit_code in (0, 2) and re.search(summary, output, re.IGNORECASE | re.MULTILINE)
            and re.search(r"^\s*Threat\s*:\s*\S", output, re.MULTILINE)):
        return FOUND
    if exit_code == 0 and path.is_file() and clean.casefold() in map(str.casefold, output.splitlines()):
        return OK
    return ERROR


def scan(path):
    result = subprocess.run(
        [str(scanner_executable()), "-Scan", "-ScanType", "3", "-File", str(path), "-DisableRemediation"],
        capture_output=True, timeout=20, creationflags=WINDOWS_NO_WINDOW,
    )
    return classify_scan(path, result.returncode, (result.stdout + result.stderr).decode("utf-8", "replace"))


def receive(reader, output):
    size = 0
    while True:
        length = reader.read(4)
        if len(length) != 4:
            raise ValueError("Incomplete file frame")
        count = struct.unpack("!I", length)[0]
        if count == 0:
            if size == 0:
                raise ValueError("Empty file")
            return
        if count > 65536 or size + count > MAX_SIZE:
            raise ValueError("File exceeds scan limit")
        block = reader.read(count)
        if len(block) != count:
            raise ValueError("Incomplete file data")
        output.write(block)
        size += count


class DefenderServer(TCPServer):
    manifest = None
    next_check = 0

    def synchronize(self, state):
        if self.manifest is None:
            return
        current = json.loads(self.manifest.read_text(encoding="ascii"))
        port = self.server_address[1]
        if current["Port"] != port:
            raise ValueError("Manifest belongs to another scanner")
        # An operator publishing a generation also probes this socket while holding the lock.
        if self.manifest.with_suffix(self.manifest.suffix + ".lock").exists():
            return
        if (current["EngineVersion"], current["PublishedAt"]) != state:
            publish(self.manifest, port, False, local=True)

    def service_actions(self):
        if self.manifest is None or time.monotonic() < self.next_check:
            return
        self.next_check = time.monotonic() + 300
        try:
            self.synchronize(defender_state())
        except (OSError, KeyError, TypeError, ValueError, subprocess.SubprocessError) as error:
            print(f"Defender sync unavailable: {type(error).__name__}", file=sys.stderr, flush=True)


class ScannerHandler(StreamRequestHandler):
    timeout = 5

    def handle(self):
        try:
            command = bytearray()
            while len(command) < 8:
                byte = self.rfile.read(1)
                if byte == b"\0":
                    break
                if not byte:
                    return
                command.extend(byte)
            if command == b"zENGINE":
                version, published = defender_state()
                self.server.synchronize((version, published))
                result = json.dumps({"version": version, "published": published}).encode("ascii")
            elif command == b"zSCAN":
                before = defender_state()
                with tempfile.TemporaryDirectory(prefix="caps-defender-") as temp:
                    path = Path(temp) / "upload.bin"
                    with path.open("wb") as output:
                        receive(self.rfile, output)
                    result = scan(path)
                after = defender_state()
                if after != before:
                    self.server.synchronize(after)
                    result = ERROR
            else:
                result = ERROR
        except OSError as error:
            result = FOUND if getattr(error, "winerror", None) in (225, 226) else ERROR
        except (KeyError, TypeError, ValueError, subprocess.SubprocessError):
            result = ERROR
        try:
            self.wfile.write(result + b"\0")
        except OSError:
            pass


def request(port, command, payload=None):
    with socket.create_connection((HOST, port), timeout=30) as client:
        if payload is not None:
            command += struct.pack("!I", len(payload)) + payload + bytes(4)
        client.sendall(command)
        with client.makefile("rb") as reader:
            response = bytearray()
            for _ in range(512):
                byte = reader.read(1)
                if byte == b"\0":
                    return bytes(response)
                if not byte:
                    break
                response.extend(byte)
    raise ValueError("Incomplete scanner response")


def get_state(port):
    state = json.loads(request(port, b"zENGINE\0"))
    version, published = state["version"], state["published"]
    checked = int(time.time())
    if not VERSION.fullmatch(version) or type(published) is not int or not checked - MAX_AGE <= published <= checked:
        raise ValueError("Invalid or stale Defender signatures")
    return version, published, checked


def verify_local():
    # The single-threaded server cannot issue a request to its own socket.
    version, published = defender_state()
    with tempfile.TemporaryDirectory(prefix="caps-health-") as temp:
        path = Path(temp) / "upload.bin"
        path.write_bytes(b"ordinary synthetic document")
        if scan(path) != OK:
            raise ValueError("Defender self-test failed")
    if defender_state() != (version, published) or published > int(time.time()):
        raise ValueError("Defender changed during verification")
    return version, published, int(time.time())


def publish(manifest, port, require_rescan, *, local=False):
    lock = manifest.with_suffix(manifest.suffix + ".lock")
    with lock.open("x", encoding="ascii"):
        pass
    temp_path = None
    try:
        previous = json.loads(manifest.read_text(encoding="ascii")) if manifest.exists() else None
        if local:
            if not previous or previous["Port"] != port or not VERSION.fullmatch(previous["EngineVersion"]):
                raise ValueError("Initialize the scanner manifest manually first")
            version, published, checked = verify_local()
        else:
            version, published, _ = get_state(port)
            if request(port, b"zSCAN\0", b"ordinary synthetic document") != OK:
                raise ValueError("Scanner did not accept the benign fixture")
            verified, verified_at, checked = get_state(port)
            if (version, published) != (verified, verified_at):
                raise ValueError("Defender signatures changed during publication")
        previous_defender = previous and VERSION.fullmatch(previous["EngineVersion"])
        if previous_defender and (published < previous["PublishedAt"]
                or tuple(map(int, version.rsplit("/", 1)[1].split(".")))
                < tuple(map(int, previous["EngineVersion"].rsplit("/", 1)[1].split(".")))):
            raise ValueError("Refusing older Defender signatures")
        changed = not previous_defender or (version, published) != (previous["EngineVersion"], previous["PublishedAt"])
        generation = previous["Generation"] + int(changed or require_rescan) if previous else 1
        minimum = generation if require_rescan or not previous_defender else previous["MinimumGeneration"]
        revision = hashlib.sha256(f"{version}/{published}".encode("ascii")).hexdigest()
        state = dict(Port=port, Generation=generation, MinimumGeneration=minimum, PublishedAt=published,
                     CheckedAt=checked, Revision=revision, EngineVersion=version)
        with tempfile.NamedTemporaryFile(dir=manifest.parent, delete=False, mode="w", encoding="ascii") as stream:
            temp_path = Path(stream.name)
            json.dump(state, stream)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp_path, manifest)
        print(f"Defender generation {generation} active; minimum generation {minimum}.", flush=True)
    finally:
        if temp_path is not None:
            temp_path.unlink(missing_ok=True)
        lock.unlink()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="mode", required=True)
    serve = commands.add_parser("serve")
    serve.add_argument("--port", type=int, required=True)
    serve.add_argument("--manifest", type=Path)
    commands.add_parser("update")
    promote = commands.add_parser("publish")
    promote.add_argument("manifest", type=Path)
    promote.add_argument("port", type=int)
    promote.add_argument("--require-rescan", action="store_true")
    commands.add_parser("status").add_argument("manifest", type=Path)
    args = parser.parse_args()
    try:
        if args.mode == "serve":
            if sys.platform != "win32":
                raise ValueError("The scanner launcher requires Windows Defender Antivirus")
            with DefenderServer((HOST, args.port), ScannerHandler) as server:
                server.manifest = args.manifest
                if args.manifest:
                    publish(args.manifest, args.port, False, local=True)
                    server.next_check = time.monotonic() + 300
                else:
                    defender_state()
                server.serve_forever()
        elif args.mode == "update":
            powershell("Update-MpSignature")
        elif args.mode == "publish":
            publish(args.manifest, args.port, args.require_rescan)
        else:
            state = json.loads(args.manifest.read_text(encoding="ascii"))
            version, published, checked = get_state(state["Port"])
            if (version != state["EngineVersion"] or published != state["PublishedAt"]
                    or checked - state["CheckedAt"] > MAX_AGE):
                raise ValueError("Defender manifest needs to be republished")
            print(f"Defender generation {state['Generation']}; definitions age {checked - published}s.")
    except (OSError, KeyError, TypeError, ValueError, subprocess.SubprocessError) as error:
        detail = str(error) if isinstance(error, ValueError) else type(error).__name__
        print(f"Defender scanner operation failed: {detail}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 0
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
