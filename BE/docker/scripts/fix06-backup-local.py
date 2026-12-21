"""Exercise selective export and recovery using generated records only. No remote destinations."""

import argparse
import json
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
from uuid import UUID

VN = timezone(timedelta(hours=7))
LIMIT = 12_000_000_000
FIELDS = {
    "ledger": ("id", "amount"),
    "document": ("id", "encryptedObject"),
    "chat": ("id", "content"),
    "payment": ("id", "status"),
}


def export_fixture(rows):
    # No raw database dump or unfiltered object directory enters the bundle.
    return [
        {"kind": row["kind"], **{key: row[key] for key in FIELDS[row["kind"]]}}
        for row in rows
        if row["kind"] in FIELDS and row.get("eligible") is True
    ]


def schedule(now, used, incoming, minutes=120, warning=80):
    if min(used, incoming) < 0 or not 0 <= minutes < 1440 or not 70 <= warning <= 90:
        raise ValueError("Invalid backup parameters.")
    local = now.astimezone(VN)
    due = local.replace(hour=minutes // 60, minute=minutes % 60, second=0, microsecond=0)
    if due <= local:
        due += timedelta(days=1)
    total = used + incoming
    state = ("blocked" if total > LIMIT else "critical" if total * 100 >= LIMIT * 95
             else "warning" if total * 100 >= LIMIT * warning else "normal")
    return due, state


def restore(bundle, expected, removed, holds, *, decisions_verified):
    if not decisions_verified or sha256(bundle).hexdigest() != expected:
        raise ValueError("Recovery gate closed.")
    manifest = json.loads(bundle)
    if manifest.get("format") != "synthetic-fix06-v1":
        raise ValueError("Unknown fixture.")
    result = {}
    for row in manifest["records"]:
        fields = FIELDS.get(row["kind"])
        if not fields or set(row) != {"kind", *fields}:
            raise ValueError("Unexpected recovery fields.")
        key = (row["kind"], row["id"])
        if key in removed or key in holds:
            continue
        if key in result and result[key] != row:
            raise ValueError("Conflicting ledger or document record.")
        result[key] = row
    return result


def local_roundtrip(payload):
    for tool in ("age", "age-keygen", "rclone"):
        if not shutil.which(tool):
            raise RuntimeError(f"{tool} unavailable. No encrypted transfer performed.")
    with tempfile.TemporaryDirectory(prefix="caps-fix06-") as folder:
        root = Path(folder)
        identity = root / "test.key"
        def run(*args, data=None):
            return subprocess.run(args, input=data, capture_output=True, check=True, timeout=30).stdout
        run("age-keygen", "-o", identity)
        recipient = run("age-keygen", "-y", identity).decode().strip()
        encrypted = run("age", "-r", recipient, data=payload)
        source, copy = root / "fixture.age", root / "copy.age"
        source.write_bytes(encrypted)
        run("rclone", "copyto", str(source.resolve()), str(copy.resolve()), "--immutable")
        if copy.read_bytes() != encrypted:
            raise RuntimeError("Encrypted copy failed verification.")
        return run("age", "-d", "-i", identity, copy)


def drill(transfer):
    now = datetime(2027, 1, 1, 1, 30, tzinfo=VN)
    due, _ = schedule(now, 0, 0)
    assert due.hour == 2 and due.minute == 0
    for size, state in [(9_600_000_000, "warning"), (11_400_000_000, "critical"), (LIMIT + 1, "blocked")]:
        assert schedule(now, size - 1, 1)[1] == state
    ledger = dict(kind="ledger", id=1, amount=50000, eligible=True)
    rows = [ledger, ledger, dict(kind="document", id=2, encryptedObject="mock", eligible=True),
            dict(kind="chat", id=3, content="mock", eligible=True),
            dict(kind="payment", id=4, status="PAID", checkoutUrl="PRIVATE", qr="PRIVATE", eligible=True)]
    for kind in ("identity", "temporaryChat", "attachment", "session", "debug", "cache", "key"):
        rows.append(dict(kind=kind, id=5, content="PRIVATE", eligible=False))
    payload = json.dumps({"format": "synthetic-fix06-v1", "records": export_fixture(rows)}).encode()
    assert b"PRIVATE" not in payload
    expected = sha256(payload).hexdigest()
    if transfer:
        payload = local_roundtrip(payload)
    for candidate, verified in [(payload + b"x", True), (payload, False)]:
        try:
            restore(candidate, expected, set(), set(), decisions_verified=verified)
        except ValueError:
            continue
        raise RuntimeError("Unsafe restore accepted.")
    result = restore(payload, expected, {("chat", 3)}, {("document", 2)}, decisions_verified=True)
    assert set(result) == {("ledger", 1), ("payment", 4)}
    assert sum(r.get("amount", 0) for r in result.values()) == 50000
    print("PASS: synthetic selection, capacity, restore gate, deletion replay, holds and ledger.")
    print("Encrypted local transfer verified." if transfer else "No encryption, transfer or external storage used.")
    return len(payload)


def fixture_settings(folder, now):
    rows = json.loads((folder / "settings.json").read_bytes())
    if not isinstance(rows, list):
        raise ValueError("Expected an approved policy list.")
    rules = {"backup": (14, 7, 30), "schedule": (120, 0, 1439),
             "drill": (30, 7, 90), "capacity": (80, 70, 90)}
    selected = {key: limits[0] for key, limits in rules.items()}
    for row in rows:
        key = row["Key"]
        if key not in rules:
            continue
        effective = datetime.fromisoformat(row["EffectiveAt"].replace("Z", "+00:00"))
        value = row["Value"]
        if type(value) is not int or not rules[key][1] <= value <= rules[key][2]:
            raise ValueError("Invalid local policy value.")
        if effective <= now:
            selected[key] = value
    return selected


def report(folder, state):
    temp = folder / "backup-status.next"
    temp.write_text(json.dumps(state), encoding="utf-8")
    temp.replace(folder / "backup-status.json")


def isolated_run(fixture, watch=False):
    if not fixture.int:
        raise ValueError("Invalid fixture.")
    folder = Path(tempfile.gettempdir()) / ("caps-fix06-" + fixture.hex)
    if not folder.is_dir() or folder.resolve() != folder.absolute():
        raise ValueError("Prepare a local fixture before starting a drill.")
    last_run = None
    while True:
        now = datetime.now(VN)
        try:
            rules = fixture_settings(folder, now)
            due, capacity = schedule(now, 0, 0, rules["schedule"], rules["capacity"])
            today = due - timedelta(days=1)
            if not watch or (today.date() == now.date() and last_run != today.date()):
                size = drill(True)
                completed = datetime.now(VN)
                due, capacity = schedule(completed, 0, size, rules["schedule"], rules["capacity"])
                # A rehearsal discards both the ciphertext and its throwaway key after verification.
                report(folder, dict(Verified=True, At=completed.isoformat(), Bytes=size,
                                    Next=due.isoformat(), Warning=capacity != "normal",
                                    Expires=(completed + timedelta(days=rules["backup"])).isoformat(),
                                    NextDrill=(completed + timedelta(days=rules["drill"])).isoformat()))
                last_run = now.date()
        except Exception:
            report(folder, dict(Verified=False, At=now.isoformat()))
            if not watch:
                raise
        if not watch:
            return
        time.sleep(60)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--local-transfer", action="store_true")
    parser.add_argument("--fixture-id", type=UUID)
    parser.add_argument("--watch", action="store_true")
    args = parser.parse_args()
    if args.fixture_id:
        isolated_run(args.fixture_id, args.watch)
    elif args.watch:
        parser.error("A scheduled drill requires --fixture-id.")
    else:
        drill(args.local_transfer)
