"""Synthetic sandbox test fixture only; never included in production worker images."""
import json
import os
from pathlib import Path
import socket
import resource
import subprocess
import sys
import time

job = json.loads(sys.stdin.buffer.read(4096))
op = job.get("operation") or job.get("Title")
if op == "hang":
    subprocess.Popen([sys.executable, "-c", "import time; time.sleep(120)"], start_new_session=True)
    time.sleep(120)
elif op in ("stdout", "stderr"):
    target = sys.stdout if op == "stdout" else sys.stderr
    target.write("DUMMY_PRIVATE_TEXT" * 4096)
    target.flush()
    time.sleep(120)
elif op == "bad_json":
    sys.stdout.write("DUMMY_PRIVATE_TEXT")
elif op == "fail":
    sys.stderr.write("DUMMY_PRIVATE_TEXT")
    sys.exit(1)
else:
    denied = False
    try:
        Path("/opt/probe-denied").write_text("fake")
    except OSError:
        denied = True
    connected = False
    try:
        socket.create_connection(("host.docker.internal", int(job.get("port", 1))), timeout=0.5).close()
        connected = True
    except OSError:
        pass
    status = Path("/proc/self/status").read_text()
    limits = {name: Path("/sys/fs/cgroup/" + name).read_text().strip()
              for name in ("memory.max", "memory.swap.max", "pids.max", "cpu.max")}
    result = {"uid": os.getuid(), "nofile": resource.getrlimit(resource.RLIMIT_NOFILE), "root_denied": denied,
        "dummy_secret": os.getenv("DUMMY_PARENT_SECRET"), "connected": connected,
        "canary_readable": Path(job.get("canary", "/not-mounted-fake-canary")).is_file(),
        "no_new_privileges": "NoNewPrivs:\t1" in status,
        "seccomp": "Seccomp:\t2" in status,
        "caps": next(line for line in status.splitlines() if line.startswith("CapEff:")),
        "network_interfaces": sorted(os.listdir("/sys/class/net")), "limits": limits,
        "mounts": Path("/proc/mounts").read_text(), "pid": os.getpid()}
    print(json.dumps({"ok": True, "result": result}))
