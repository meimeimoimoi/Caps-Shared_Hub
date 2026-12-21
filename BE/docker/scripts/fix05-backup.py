"""Package a paired backup and stage it for an approved infrastructure restore."""

import argparse
from datetime import datetime, timezone
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile


NAMESPACE = "shared-hub-fix05-restore"
APPROVER = "system-admin"
COMPONENTS = ("postgres.dump", "postgres-globals.sql", "seaweedfs.tar")
MANIFEST = "manifest.json"
METADATA_LIMIT = 16 * 1024


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_metadata(path):
    with path.open("rb") as source:
        return source.read(METADATA_LIMIT + 1)


def parse_metadata(payload):
    require(len(payload) <= METADATA_LIMIT, "Metadata is too large.")
    value = json.loads(payload)
    require(isinstance(value, dict), "Metadata must be a JSON object.")
    return value


def parse_time(value):
    require(isinstance(value, str), "Expected an ISO 8601 timestamp.")
    timestamp = datetime.fromisoformat(value)
    require(timestamp.utcoffset() is not None, "Timestamp must include its time zone.")
    return timestamp.astimezone(timezone.utc)


def add_member(archive, name, source, size):
    member = tarfile.TarInfo(name)
    member.size = size
    member.mode = 0o600
    archive.addfile(member, source)


def pack(args):
    inputs = (args.postgres_dump, args.postgres_globals, args.seaweedfs_tar)
    require(all(path.is_file() and path.stat().st_size for path in inputs),
            "Provide all three exports from the same quiesced checkpoint.")
    with args.postgres_dump.open("rb") as source:
        require(source.read(5) == b"PGDMP", "Use a PostgreSQL custom-format dump.")
    manifest = json.dumps({
        "format": 1,
        "checkpointId": args.checkpoint_id,
        "sourceEnvironment": args.environment,
        "capturedAt": parse_time(args.captured_at).isoformat(),
    }).encode("utf-8")
    require(len(manifest) <= METADATA_LIMIT, "Manifest is too large.")

    with tempfile.TemporaryDirectory(prefix=".fix05-pack-", dir=args.output.parent) as scratch:
        encrypted = Path(scratch) / "bundle.age"
        with encrypted.open("wb") as output, subprocess.Popen(
            ["age", "--encrypt", "--recipients-file", str(args.recipients_file)],
            stdin=subprocess.PIPE, stdout=output,
        ) as age:
            with age.stdin as stream, tarfile.open(fileobj=stream, mode="w|") as archive:
                add_member(archive, MANIFEST, BytesIO(manifest), len(manifest))
                for name, path in zip(COMPONENTS, inputs, strict=True):
                    with path.open("rb") as source:
                        add_member(archive, name, source, os.fstat(source.fileno()).st_size)
            require(age.wait() == 0, "Backup encryption failed.")

        # Publishing an exclusive hard link keeps a previous backup and any incomplete output separate.
        os.link(encrypted, args.output)
    print("Encrypted checkpoint packaged.")


def verified_approval(args):
    payload = read_metadata(args.approval)
    approval = parse_metadata(payload)
    result = subprocess.run(
        [
            "ssh-keygen", "-Y", "verify", "-f", str(args.allowed_signers),
            "-I", APPROVER, "-n", NAMESPACE, "-s", str(args.signature),
        ],
        input=payload, capture_output=True,
    )
    require(result.returncode == 0, "The System Admin approval signature could not be verified.")
    require(approval.get("target") == args.target, "The approval is for a different restore target.")
    checkpoint_id = approval.get("checkpointId")
    digest = approval.get("backupSha256")
    require(isinstance(checkpoint_id, str) and bool(checkpoint_id.strip()), "Missing approved checkpoint ID.")
    require(isinstance(digest, str) and re.fullmatch(r"[0-9a-f]{64}", digest),
            "The approval must contain the encrypted backup's lowercase SHA-256.")
    require(parse_time(approval.get("expiresAt")) > datetime.now(timezone.utc), "The approval has expired.")
    return approval


def copy_verified_bundle(source, destination, expected_digest):
    digest = sha256()
    with source.open("rb") as bundle, destination.open("xb") as encrypted:
        while block := bundle.read(1024 * 1024):
            digest.update(block)
            encrypted.write(block)
    require(digest.hexdigest() == expected_digest, "The encrypted backup does not match the approved SHA-256.")


def stage_payload(ciphertext, identity, staging):
    remaining = set(COMPONENTS) | {MANIFEST}
    with subprocess.Popen(
        ["age", "--decrypt", "--identity", str(identity), str(ciphertext)],
        stdout=subprocess.PIPE,
    ) as age:
        with age.stdout as stream:
            with tarfile.open(fileobj=stream, mode="r|") as archive:
                for member in archive:
                    require(member.name in remaining and member.isfile(), "Unexpected backup member.")
                    if member.name == MANIFEST:
                        require(member.size <= METADATA_LIMIT, "The backup manifest is too large.")
                    remaining.remove(member.name)
                    with archive.extractfile(member) as source, (staging / member.name).open("xb") as output:
                        shutil.copyfileobj(source, output)
            # Drain after the tar end marker so age verifies the complete ciphertext.
            with open(os.devnull, "wb") as sink:
                shutil.copyfileobj(stream, sink)
        require(age.wait() == 0, "Backup decryption failed.")
    require(not remaining, "The backup is missing one or more components.")


def stage(args):
    require(not args.output.exists(), "The restore destination must be new.")
    approval = verified_approval(args)
    identity = args.identity.resolve()
    require(not identity.is_relative_to(args.bundle.resolve().parent),
            "Load the decryption identity from a location separate from the backup directory.")
    require(not identity.is_relative_to(args.output.resolve()),
            "The decryption identity must stay outside the restore destination.")

    with tempfile.TemporaryDirectory(prefix=".fix05-restore-", dir=args.output.parent) as scratch:
        scratch = Path(scratch)
        ciphertext = scratch / "bundle.age"
        copy_verified_bundle(args.bundle, ciphertext, approval.get("backupSha256"))
        stage_payload(ciphertext, identity, scratch)
        manifest = parse_metadata(read_metadata(scratch / MANIFEST))
        require(manifest.get("format") == 1 and manifest.get("checkpointId") == approval["checkpointId"],
                "The backup manifest does not match the approved checkpoint.")
        parse_time(manifest.get("capturedAt"))
        require(parse_time(approval["expiresAt"]) > datetime.now(timezone.utc),
                "The approval expired while staging the backup.")

        ready = scratch / "restore-ready.json"
        ready.write_text(json.dumps({
            "checkpointId": manifest["checkpointId"],
            "backupSha256": approval["backupSha256"],
            "target": approval["target"],
            "approvedBy": APPROVER,
            "approvalExpiresAt": approval["expiresAt"],
            "stagedAt": datetime.now(timezone.utc).isoformat(),
        }), encoding="utf-8")
        args.output.mkdir(mode=0o700)
        for name in (*COMPONENTS, MANIFEST):
            (scratch / name).rename(args.output / name)
        # Downstream restore operations use this marker only after all components are published.
        ready.rename(args.output / ready.name)
    print("Approved restore staged. Apply it with the infrastructure runbook.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    packaging = commands.add_parser("pack")
    for name in ("postgres-dump", "postgres-globals", "seaweedfs-tar", "recipients-file", "output"):
        packaging.add_argument(f"--{name}", type=Path, required=True)
    for name in ("checkpoint-id", "environment", "captured-at"):
        packaging.add_argument(f"--{name}", required=True)

    restore = commands.add_parser("stage")
    for name in ("bundle", "approval", "signature", "allowed-signers", "identity", "output"):
        restore.add_argument(f"--{name}", type=Path, required=True)
    restore.add_argument("--target", required=True)
    args = parser.parse_args()
    try:
        if args.command == "pack":
            pack(args)
        else:
            stage(args)
    except (OSError, ValueError, tarfile.TarError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
