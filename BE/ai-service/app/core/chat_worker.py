"""Bounded IPC between the reader and the local FIX-03 launcher. No Docker API in the reader."""
import json
import os
import socket
import struct
import time

# One connection per file. Never accept a command, filename, image or environment over IPC.
HELLO = b"CAPS-DOC-1\n"
HEADER = struct.Struct("!IdBBII")  # size, monotonic deadline, pages, OCR pages, minimum text, character budget
LENGTH = struct.Struct("!I")
MAX_BYTES = 5 * 1024 * 1024
MAX_REPLY = 128 * 1024


class WorkerUnavailable(RuntimeError):
    pass


def remaining(deadline):
    seconds = deadline - time.monotonic()
    if seconds <= 0:
        raise TimeoutError
    return seconds


def receive(stream, size, deadline, cancel=None):
    data = bytearray()
    while len(data) < size:
        if cancel is not None and cancel.is_set():
            raise TimeoutError
        stream.settimeout(min(0.2, remaining(deadline)))
        try:
            chunk = stream.recv(min(65536, size - len(data)))
        except socket.timeout:
            continue
        if not chunk:
            raise WorkerUnavailable
        data.extend(chunk)
    return bytes(data)


def connect(path, deadline):
    if not path or not os.path.isabs(path) or not hasattr(socket, "AF_UNIX"):
        raise WorkerUnavailable
    stream = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        stream.settimeout(min(2, remaining(deadline)))
        stream.connect(path)
        return stream
    except Exception:
        stream.close()
        raise


def request(path, data=None, *, deadline=None, cancel=None, **args):
    if deadline is None:
        deadline = time.monotonic() + (2 if data is None else 60)
    try:
        with connect(path, deadline) as stream:
            hello = receive(stream, len(HELLO), min(deadline, time.monotonic() + 2), cancel)
            if hello != HELLO:
                raise WorkerUnavailable
            if data is None:
                return
            if not 0 < len(data) <= MAX_BYTES:
                raise WorkerUnavailable
            header = HEADER.pack(len(data), deadline, args["max_pages"], args["ocr_max_pages"],
                                 args["min_text_chars"], args["max_chars"])
            stream.settimeout(min(2, remaining(deadline)))
            stream.sendall(header)
            stream.sendall(data)
            size, = LENGTH.unpack(receive(stream, LENGTH.size, deadline, cancel))
            if not 0 < size <= MAX_REPLY:
                raise WorkerUnavailable
            reply = json.loads(receive(stream, size, deadline, cancel))
    except TimeoutError:
        raise
    except (OSError, ValueError, struct.error, RecursionError):
        raise WorkerUnavailable from None
    if not isinstance(reply, dict):
        raise WorkerUnavailable
    if reply.get("error") == "rejected":
        raise ScanRejected
    if reply.get("error") == "timeout":
        raise TimeoutError
    if set(reply) != {"result"} or not isinstance(reply["result"], dict):
        raise WorkerUnavailable
    return reply["result"]


class ScanRejected(RuntimeError):
    pass
