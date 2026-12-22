"""Read-only D03 retention preview for the disputed-file audit trail."""

import argparse
import calendar
from datetime import datetime, timedelta, timezone, UTC
from http import HTTPStatus
import json
import os
from pathlib import Path
import runpy
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request
from uuid import UUID


ARCHIVE = runpy.run_path(str(Path(__file__).with_name("dispute-audit-archive.py")))
SOURCES = {"workflow", "notification", "seaweedfs"}
GROUPS = {"security", "evidence", "pol-aud"}
VIETNAM_TIME = timezone(timedelta(hours=7))


def instant(value):
    result = datetime.fromisoformat(value)
    if result.utcoffset() is None:
        raise ValueError("Timestamps require an explicit time zone")
    return result.astimezone(UTC)


def add_years(value, years):
    local = value.astimezone(VIETNAM_TIME)
    year = local.year + years
    return local.replace(year=year, day=min(local.day, calendar.monthrange(year, local.month)[1])).astimezone(UTC)


def origin(value):
    parsed = urlsplit(value)
    if (
        parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username is not None
        or parsed.path not in {"", "/"} or parsed.query or parsed.fragment
    ):
        raise ValueError("Expected an HTTP(S) origin")
    return value.rstrip("/")


def current_hold(workflow, key, case_id):
    request = Request(f"{workflow}/internal/dispute-audit-holds/{case_id}", headers={"X-Internal-Key": key})
    try:
        with ARCHIVE["FILER_CLIENT"].open(request, timeout=5) as response:
            decision = json.loads(response.read(4096))
    except (URLError, ValueError, TimeoutError):
        return None
    if not isinstance(decision, dict) or decision.get("success") is not True:
        return None
    held = decision.get("data")
    return held if isinstance(held, bool) else None


def inventory_rows(db_inventory, cases, filer):
    rows = {}

    def collect(source, entries):
        for entry in entries:
            case_id = str(UUID(entry["caseId"]))
            event_id = str(UUID(entry["eventId"]))
            if case_id not in cases:
                raise ValueError("Inventory contains a case outside the approved scope")
            copies = rows.setdefault((case_id, event_id), {})
            if source in copies:
                raise ValueError("Inventory contains a duplicate record")
            copies[source] = entry

    for source in ("workflow", "notification"):
        collect(source, db_inventory[source])
    for case_id in cases:
        try:
            collect("seaweedfs", ARCHIVE["read_case"](filer, case_id))
        except HTTPError as error:
            if error.code != HTTPStatus.NOT_FOUND:
                raise
    return rows


def assess(copies, groups, settled_at, held, as_of):
    configured = isinstance(groups, list) and bool(groups) and all(
        isinstance(group, str) and group in GROUPS for group in groups
    )
    recheck = held is not False
    if set(copies) != SOURCES or copies["workflow"].get("pending") is not False:
        return ("held" if held is True else "hold_unverified" if recheck else "inventory_incomplete"), None
    timestamps = {instant(row["at"]) for row in copies.values()}
    if len(timestamps) != 1 or not configured or ("evidence" in groups and settled_at is None):
        return ("held" if held is True else "hold_unverified" if recheck else "classification_or_date_unverified"), None

    event_at = timestamps.pop()
    expires = []
    if "security" in groups:
        expires.append(add_years(event_at, 1))
    if "evidence" in groups:
        expires.append(add_years(instant(settled_at), 5))
    if "pol-aud" in groups:
        expires.append(add_years(event_at, 10))
    expiry = max(expires)
    if held is True:
        return "held", expiry
    if recheck:
        return "hold_unverified", expiry
    return ("eligible" if as_of >= expiry else "within_retention"), expiry


def preview(db_inventory, classification, workflow, key, filer, as_of):
    cases = classification["cases"]
    if not cases or any(str(UUID(case_id)) != case_id for case_id in cases):
        raise ValueError("Classification requires canonical case IDs")
    rows = inventory_rows(db_inventory, cases, filer)
    holds = {case_id: current_hold(workflow, key, case_id) for case_id in cases}
    report = {"asOf": as_of.isoformat(), "candidates": [], "excluded": []}
    for (case_id, event_id), copies in sorted(rows.items()):
        case = cases[case_id]
        status, expires = assess(
            copies, case["records"].get(event_id), case.get("settledAt"), holds[case_id], as_of,
        )
        report["candidates" if status == "eligible" else "excluded"].append({
            "caseId": case_id,
            "eventId": event_id,
            "copies": sorted(copies),
            "status": status,
            "expiresAt": expires.isoformat() if expires is not None else None,
        })
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db-inventory", type=Path, required=True)
    parser.add_argument("--classification", type=Path, required=True)
    parser.add_argument("--workflow-url", type=origin, required=True)
    parser.add_argument("--filer-url", type=origin, default="http://127.0.0.1:8888")
    parser.add_argument("--as-of", type=instant, required=True)
    args = parser.parse_args()
    key = os.environ.get("DISPUTE_AUDIT_HOLD_KEY")
    if not key:
        parser.error("Set DISPUTE_AUDIT_HOLD_KEY for Workflow's internal hold check")
    report = preview(
        json.loads(args.db_inventory.read_text(encoding="utf-8")),
        json.loads(args.classification.read_text(encoding="utf-8")),
        args.workflow_url, key, args.filer_url, args.as_of,
    )
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
