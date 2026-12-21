"""Local Docker execution boundary. This trusted launcher never mounts host paths or forwards secrets."""
import json
import math
import os
from pathlib import Path
import shutil
import socket
import struct
import subprocess
import tempfile
import threading
import time
import uuid

_SLOT = threading.BoundedSemaphore(1)
MAX_INPUT = 32 * 1024 * 1024
MAX_OUTPUT = 8 * 1024 * 1024
MAX_STDERR = 64 * 1024


class SandboxError(RuntimeError):
    """A fixed public failure code without worker output or document contents."""


def _scan_manifest(path):
    try:
        with Path(path).open("rb") as stream:
            data = stream.read(4097)
        if len(data) > 4096:
            raise ValueError
        manifest = json.loads(data)
        now = int(time.time())
        port, generation, minimum, published, checked = (
            manifest[key] for key in ("Port", "Generation", "MinimumGeneration", "PublishedAt", "CheckedAt")
        )
        revision = manifest["Revision"]
        version = manifest["EngineVersion"]
        if (not all(type(value) is int for value in (port, generation, minimum, published, checked))
                or not 1 <= port <= 65535 or not 1 <= minimum <= generation
                or not now - 72 * 3600 <= published <= checked <= now + 300
                or not isinstance(revision, str) or len(revision) != 64
                or any(char not in "0123456789abcdefABCDEF" for char in revision)
                or not isinstance(version, str) or not version.startswith("Microsoft Defender ")
                or len(version) > 256 or not version.isascii()):
            raise ValueError
        return manifest
    except (OSError, ValueError, KeyError, TypeError):
        raise SandboxError("FILE_SCAN_UNAVAILABLE") from None


def _scan_file(content, deadline, cancel_event):
    manifest_path = os.environ.get("FILE_WORKER_SCAN_MANIFEST")
    manifest = _scan_manifest(manifest_path) if manifest_path else None
    scanner_port = manifest["Port"] if manifest else os.environ.get("FILE_WORKER_LOCAL_SCAN_PORT")
    if scanner_port is None:
        return
    if not content:
        raise SandboxError("FILE_SCAN_REJECTED")

    def remaining():
        if cancel_event is not None and cancel_event.is_set():
            raise SandboxError("FILE_WORKER_CANCELLED")
        seconds = deadline - time.monotonic()
        if seconds <= 0:
            raise SandboxError("FILE_WORKER_TIMEOUT")
        return seconds

    def require_version():
        if manifest is None:
            return
        reply = bytearray()
        with socket.create_connection(("127.0.0.1", int(scanner_port)), remaining()) as version_stream:
            version_stream.sendall(b"zENGINE\0")
            while len(reply) < 512:
                version_stream.settimeout(remaining())
                fragment = version_stream.recv(1)
                if not fragment:
                    break
                if fragment == b"\0":
                    state = json.loads(reply)
                    if isinstance(state, dict) and state.get("version") == manifest["EngineVersion"]:
                        return
                    break
                reply.extend(fragment)
        raise SandboxError("FILE_SCAN_UNAVAILABLE")

    try:
        require_version()
        with socket.create_connection(("127.0.0.1", int(scanner_port)), remaining()) as stream:
            stream.sendall(b"zSCAN\0")
            view = memoryview(content)
            for offset in range(0, len(view), 65536):
                chunk = view[offset:offset + 65536]
                stream.settimeout(remaining())
                stream.sendall(struct.pack("!I", len(chunk)))
                stream.settimeout(remaining())
                stream.sendall(chunk)
            stream.sendall(bytes(4))
            reply = bytearray()
            while len(reply) < 512:
                stream.settimeout(remaining())
                byte = stream.recv(1)
                if not byte:
                    break
                if byte == b"\0":
                    if reply == b"stream: OK":
                        require_version()
                        if manifest_path and _scan_manifest(manifest_path) != manifest:
                            raise SandboxError("FILE_SCAN_UNAVAILABLE")
                        return
                    if reply.startswith(b"stream: ") and reply.endswith(b" FOUND"):
                        require_version()
                        if manifest_path and _scan_manifest(manifest_path) != manifest:
                            raise SandboxError("FILE_SCAN_UNAVAILABLE")
                        raise SandboxError("FILE_SCAN_REJECTED")
                    break
                reply.extend(byte)
    except (OSError, ValueError, OverflowError):
        raise SandboxError("FILE_SCAN_UNAVAILABLE") from None
    raise SandboxError("FILE_SCAN_UNAVAILABLE")


def run_job(payload, *, timeout=60, cancel_event=None, scan_content=None):
    if cancel_event is not None and cancel_event.is_set():
        raise SandboxError("FILE_WORKER_CANCELLED")
    try:
        timeout = float(timeout)
    except (TypeError, ValueError, OverflowError):
        raise SandboxError("FILE_WORKER_TIMEOUT") from None
    if not math.isfinite(timeout) or timeout <= 0:
        raise SandboxError("FILE_WORKER_TIMEOUT")
    if not _SLOT.acquire(blocking=False):
        raise SandboxError("FILE_WORKER_BUSY")
    deadline = time.monotonic() + min(timeout, 60)
    try:
        if scan_content is not None:
            _scan_file(scan_content, min(deadline, time.monotonic() + 30), cancel_event)
        data = json.dumps(payload() if callable(payload) else payload, ensure_ascii=False).encode("utf-8")
        if len(data) > MAX_INPUT:
            raise SandboxError("FILE_WORKER_INPUT_LIMIT")
    except SandboxError:
        _SLOT.release()
        raise
    except Exception:
        _SLOT.release()
        raise SandboxError("FILE_WORKER_INPUT_LIMIT") from None
    name = "caps-file-" + uuid.uuid4().hex
    docker = shutil.which("docker")
    if not docker:
        _SLOT.release()
        raise SandboxError("FILE_WORKER_UNAVAILABLE")
    image = os.environ.get("FILE_WORKER_IMAGE", "caps-file-python:fix03d")
    if not image or image.startswith("-") or any(c.isspace() for c in image):
        _SLOT.release()
        raise SandboxError("FILE_WORKER_UNAVAILABLE")
    stopped = False
    process = None
    with tempfile.TemporaryDirectory(prefix="caps-worker-cli-") as config:
        # Ignore Docker contexts, credential helpers, remote endpoints and service credentials.
        env = {k: os.environ[k] for k in ("PATH", "SystemRoot", "WINDIR") if k in os.environ}
        env.update(DOCKER_CONFIG=config, HOME=config, USERPROFILE=config, TMP=config, TEMP=config)
        args = [docker, "run", "--pull=never", "--name", name, "--interactive", "--init",
                "--network=none", "--ipc=none", "--read-only", "--user=65532:65532",
                "--cap-drop=ALL", "--security-opt=no-new-privileges", "--pids-limit=64",
                "--cpus=1", "--memory=512m", "--memory-swap=512m", "--log-driver=none",
                "--ulimit=nofile=256:256", "--stop-timeout=0",
                "--tmpfs=/work:rw,noexec,nosuid,nodev,size=224m,mode=1777", "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=32m,mode=1777", "--workdir=/work",
                "--env=HOME=/work", "--env=TMPDIR=/work", "--env=TMP=/work", "--env=TEMP=/work",
                "--env=OMP_THREAD_LIMIT=1", image]
        stdout = bytearray()
        overflow = threading.Event()
        io_error = threading.Event()
        threads = []
        def drain(stream, target, limit):
            try:
                size = 0
                while True:
                    chunk = stream.read1(65536)
                    if not chunk:
                        break
                    size += len(chunk)
                    if size > limit:
                        overflow.set()
                        break
                    if target is not None:
                        target.extend(chunk)
            except (OSError, ValueError):
                io_error.set()
        def feed():
            try:
                process.stdin.write(data)
                process.stdin.close()
            except (OSError, ValueError):
                io_error.set()
        try:
            if time.monotonic() >= deadline:
                raise SandboxError("FILE_WORKER_TIMEOUT")
            process = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                       stderr=subprocess.PIPE, env=env, creationflags=(
                                           subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0))
            for target, args_ in ((drain, (process.stdout, stdout, MAX_OUTPUT)),
                                  (drain, (process.stderr, None, MAX_STDERR)), (feed, ())):
                thread = threading.Thread(target=target, args=args_, daemon=True)
                thread.start()
                threads.append(thread)
            while process.poll() is None:
                if cancel_event is not None and cancel_event.is_set():
                    raise SandboxError("FILE_WORKER_CANCELLED")
                if overflow.is_set():
                    raise SandboxError("FILE_WORKER_OUTPUT_LIMIT")
                if time.monotonic() >= deadline:
                    raise SandboxError("FILE_WORKER_TIMEOUT")
                time.sleep(0.02)
            for thread in threads:
                thread.join(timeout=max(0, deadline - time.monotonic()))
            if any(thread.is_alive() for thread in threads):
                raise SandboxError("FILE_WORKER_TIMEOUT")
            if overflow.is_set():
                raise SandboxError("FILE_WORKER_OUTPUT_LIMIT")
            if process.returncode != 0 or io_error.is_set():
                raise SandboxError("FILE_WORKER_FAILED")
            try:
                result = json.loads(stdout)
            except (ValueError, UnicodeError):
                raise SandboxError("FILE_WORKER_INVALID_OUTPUT") from None
            if not isinstance(result, dict) or not result.get("ok"):
                raise SandboxError("FILE_WORKER_REJECTED")
            return result["result"]
        except SandboxError:
            raise
        except (OSError, ValueError, KeyError):
            raise SandboxError("FILE_WORKER_UNAVAILABLE") from None
        finally:
            try:
                # Removing the container kills all descendants, including escaped process groups.
                cleanup = subprocess.run([docker, "rm", "--force", name], stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env, timeout=5,
                    creationflags=(subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0))
                stopped = cleanup.returncode == 0
                # A rejected launch cannot have produced a running container if Docker is healthy.
                if not stopped:
                    absent = subprocess.run([docker, "ps", "--all", "--filter", "name=^/" + name + "$",
                        "--format", "{{.Names}}"], stdin=subprocess.DEVNULL,
                        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env, timeout=5,
                        creationflags=(subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0))
                    stopped = absent.returncode == 0 and not absent.stdout.strip()
            except (OSError, subprocess.TimeoutExpired):
                stopped = False
            if process is not None:
                if process.poll() is None:
                    process.kill()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    pass
                for stream in (process.stdin, process.stdout, process.stderr):
                    stream.close()
                for thread in threads:
                    thread.join(timeout=1)
            if stopped:
                _SLOT.release()
            else:
                # Keep this process's slot closed until restart when cleanup is unverified.
                raise SandboxError("FILE_WORKER_CLEANUP_FAILED")
