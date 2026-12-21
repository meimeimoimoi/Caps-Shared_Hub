"""Run the FIX-05B drill against disposable PostgreSQL and SeaweedFS fixtures."""

import argparse
from contextlib import ExitStack, contextmanager
from datetime import datetime, timezone
from hashlib import sha256
import http.client
import io
import json
from pathlib import Path
import re
import runpy
import struct
import subprocess
import tarfile
import tempfile
import time
from uuid import uuid4
import zlib


ROOT = Path(__file__).resolve().parent
storage_fixture = runpy.run_path(str(ROOT / "test-storage-isolation.py"))
BUCKETS = storage_fixture["BUCKETS"]
STORAGE_IMAGE = storage_fixture["IMAGE"]
DATABASE_IMAGE = "postgres:17"
DATABASE = "caps_backup_fixture"
LIMIT = 16 * 1024 * 1024


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def checked(*args, data=None, label):
    result = subprocess.run(args, input=data, capture_output=True, timeout=90)
    require(result.returncode == 0, f"{label} failed (exit {result.returncode})")
    return result.stdout


@contextmanager
def stack(docker, config, name):
    def run(*args, data=None):
        return checked(*docker, *args, data=data, label=f"Docker {args[0]} ({name})")

    pg, s3, net = (f"{name}-{role}" for role in ("pg", "s3", "network"))
    with ExitStack() as cleanup:
        run("network", "create", net)
        cleanup.callback(run, "network", "rm", net)
        run("run", "--pull=never", "-d", "--name", pg, "--network", "none",
            "--tmpfs", "/var/lib/postgresql/data:rw,size=256m",
            "-e", "POSTGRES_PASSWORD=synthetic-only-fixture", "-e", f"POSTGRES_DB={DATABASE}", DATABASE_IMAGE)
        cleanup.callback(run, "rm", "-fv", pg)
        run("run", "--pull=never", "-d", "--name", s3, "--network", net,
            "-p", "127.0.0.1::8333", "--tmpfs", "/data:rw,size=512m",
            "--mount", f"type=bind,src={config},dst=/config,readonly", STORAGE_IMAGE,
            "server", "-dir=/data", "-s3", "-s3.config=/config/s3.json",
            "-ip=127.0.0.1", "-ip.bind=127.0.0.1", "-s3.ip.bind=0.0.0.0",
            "-volume.max=30", "-master.volumeSizeLimitMB=8", "-volume.fileSizeLimitMB=8")
        cleanup.callback(run, "rm", "-fv", s3)

        binding = run("port", s3, "8333/tcp").decode().strip()
        match = re.fullmatch(r"127\.0\.0\.1:(\d+)", binding)
        require(match is not None, "The SeaweedFS fixture must listen only on loopback")
        s3_fixture = storage_fixture["StorageIsolationTests"]()
        s3_fixture.port = int(match[1])

        def psql(sql):
            return run("exec", "-i", pg, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1",
                       "-U", "postgres", "-d", DATABASE, data=sql.encode())

        for _ in range(60):
            try:
                run("exec", pg, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", DATABASE)
                status, _ = s3_fixture.request("BOOTSTRAP", "PUT", f"/{BUCKETS['EXPERT']}")
                if status == 200:
                    break
            except (RuntimeError, OSError, http.client.HTTPException):
                pass
            time.sleep(0.5)
        else:
            raise RuntimeError(f"The isolated {name} PostgreSQL/SeaweedFS fixture did not become ready")

        for bucket in (BUCKETS["WORKFLOW"], BUCKETS["INGESTION"]):
            s3_fixture.assertStatus("BOOTSTRAP", "PUT", f"/{bucket}", 200)
        yield psql, s3_fixture, pg


def png_fixture():
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(b"\x00\x11\x55\x99")) + chunk(b"IEND", b""))


def pdf_fixture(label):
    text = f"BT /F1 12 Tf 10 35 Td ({label}) Tj ET".encode("ascii")
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
               b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 360 60] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
               b"<< /Length %d >>\nstream\n%s\nendstream" % (len(text), text),
               b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    pdf = b"%PDF-1.4\n"
    offsets = [0]
    for number, body in enumerate(objects, 1):
        offsets.append(len(pdf))
        pdf += b"%d 0 obj\n%s\nendobj\n" % (number, body)
    start = len(pdf)
    return (pdf + b"xref\n0 6\n0000000000 65535 f \n"
            + b"".join(b"%010d 00000 n \n" % offset for offset in offsets[1:])
            + b"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % start)


def digest(data):
    return sha256(data).hexdigest()


def archive(entries):
    output = io.BytesIO()
    with tarfile.open(fileobj=output, mode="w:") as tar:
        for name, data in entries.items():
            member = tarfile.TarInfo(name)
            member.size = len(data)
            member.mode = 0o600
            tar.addfile(member, io.BytesIO(data))
    result = output.getvalue()
    require(len(result) <= LIMIT, "Fixture archive exceeds the in-memory limit")
    return result


def read_archive(payload, expected_names):
    require(len(payload) <= LIMIT, "Decrypted fixture exceeds the in-memory limit")
    result = {}
    with tarfile.open(fileobj=io.BytesIO(payload), mode="r:") as tar:
        for member in tar:
            require(member.isfile() and member.name in expected_names and member.name not in result
                    and member.size <= LIMIT, "Unexpected fixture archive entry")
            result[member.name] = tar.extractfile(member).read()
    require(result.keys() == expected_names, "Fixture archive is incomplete")
    return result


def expect_error(age, encrypted, identity=None):
    args = [age, "-d"]
    if identity is not None:
        args.extend(("-i", str(identity)))
    rejected = subprocess.run(args, input=encrypted,
                              capture_output=True, timeout=30)
    require(rejected.returncode != 0, "age accepted a missing/wrong key or modified ciphertext")


def run_drill(docker, age, keygen):
    run_id = "caps-fix05b-" + uuid4().hex[:10]
    fixture = {
        "EXPERT": ("experts/fictional-id.png", png_fixture()),
        "WORKFLOW": ("documents/fictional-tax.pdf", pdf_fixture("Synthetic tax record")),
        "INGESTION": ("knowledge/fictional-guide.pdf", pdf_fixture("Synthetic knowledge document")),
    }
    refs = [(service, BUCKETS[service], key, digest(data)) for service, (key, data) in fixture.items()]
    expected_rows = "\n".join("|".join(ref) for ref in sorted(refs)).encode()
    select = "SELECT service,bucket,object_key,sha256 FROM fixture_file ORDER BY service;"
    start = time.monotonic()

    with (
        tempfile.TemporaryDirectory(prefix="caps-fix05b-keys-") as keys,
        tempfile.TemporaryDirectory(prefix="caps-fix05b-config-") as scratch,
        tempfile.TemporaryDirectory(prefix="caps-fix05b-archive-") as backup_folder,
    ):
        config = Path(scratch)
        bundle = Path(backup_folder) / "synthetic-shared-hub.tar.age"
        require(storage_fixture["render"](config / "s3.json").returncode == 0, "Could not generate dummy storage credentials")
        identity = Path(keys) / "restore-test.key"
        wrong_identity = Path(keys) / "wrong-test.key"
        for path in (identity, wrong_identity):
            checked(keygen, "-o", str(path), label="Generate temporary test identity")
        recipient = checked(keygen, "-y", str(identity), label="Derive test recipient").decode().strip()

        with stack(docker, config, run_id + "-src") as (psql, source, pg):
            psql("CREATE TABLE fixture_file (service text PRIMARY KEY, bucket text NOT NULL, object_key text NOT NULL, sha256 text NOT NULL);")
            for service, bucket, object_key, expected in refs:
                source.assertStatus(service, "PUT", f"/{bucket}/{object_key}", 200, fixture[service][1])
                psql(f"INSERT INTO fixture_file VALUES ('{service}', '{bucket}', '{object_key}', '{expected}');")
            require(psql(select).strip() == expected_rows, "Source fixture rows differ from intended rows")
            # The fixture has no writers after seeding. Capture the DB and matching object bytes together.
            captured_at = datetime.now(timezone.utc).isoformat()
            dump = checked(*docker, "exec", pg, "pg_dump", "-Fc", "-U", "postgres", "-d", DATABASE, label="Dump isolated PostgreSQL")
            require(dump.startswith(b"PGDMP"), "Expected a PostgreSQL custom dump")
            files = {"database.dump": dump}
            for service, bucket, object_key, expected in refs:
                status, body = source.request(service, "GET", f"/{bucket}/{object_key}")
                require(status == 200 and digest(body) == expected, f"Source content differs for {service}")
                files[f"objects/{service}"] = body
            manifest = {"format": 1, "backup_id": run_id, "captured_at": captured_at,
                        "database_sha256": digest(dump), "object_references": refs}
            files["manifest.json"] = json.dumps(manifest).encode()
            payload = archive(files)
            encrypted = checked(age, "-r", recipient, data=payload, label="Encrypt backup with a public recipient")
            require(encrypted.startswith(b"age-encryption.org/v1\n"), "Expected an encrypted age stream")
            bundle.write_bytes(encrypted)
            del payload, encrypted, files, dump
        print("Captured PostgreSQL and three S3 buckets, encrypted with public recipient, then removed source stack.", flush=True)

        encrypted = bundle.read_bytes()
        expect_error(age, encrypted)
        expect_error(age, encrypted, wrong_identity)
        modified = encrypted[:-1] + bytes([encrypted[-1] ^ 1])
        expect_error(age, modified, identity)
        clear = checked(age, "-d", "-i", str(identity), data=encrypted, label="Decrypt using separate test identity")
        expected_names = {"database.dump", "manifest.json", *(f"objects/{service}" for service in BUCKETS)}
        restored = read_archive(clear, expected_names)
        recovered_manifest = json.loads(restored["manifest.json"])
        require(recovered_manifest["format"] == 1 and recovered_manifest["backup_id"] == run_id,
                "Unexpected backup identifier or format")
        recovered_refs = [tuple(row) for row in recovered_manifest["object_references"]]
        require(sorted(recovered_refs) == sorted(refs), "Recovered manifest differs from fixture references")
        require(digest(restored["database.dump"]) == recovered_manifest["database_sha256"], "Dump checksum differs")
        for service, _, _, expected in recovered_refs:
            require(digest(restored[f"objects/{service}"]) == expected, f"Checksum differs for {service}")
        print("Missing key, wrong key and modified ciphertext rejected. Manifest and all checksums verified before restoring.", flush=True)

        restore_start = time.monotonic()
        with stack(docker, config, run_id + "-dst") as (psql, target, pg):
            require(psql("SELECT to_regclass('public.fixture_file') IS NULL;").strip() == b"t", "Target DB is not empty")
            for service, bucket, key, _ in refs:
                target.assertStatus(service, "GET", f"/{bucket}/{key}", 404)
            checked(*docker, "exec", "-i", pg, "pg_restore", "--exit-on-error", "--single-transaction",
                    "--no-owner", "--no-privileges", "-U", "postgres", "-d", DATABASE,
                    data=restored["database.dump"], label="Restore the isolated PostgreSQL dump")
            actual_rows = psql(select).strip()
            require(actual_rows == expected_rows, "Restored database rows differ")
            for line in actual_rows.decode().splitlines():
                service, bucket, object_key, expected = line.split("|")
                path = f"/{bucket}/{object_key}"
                target.assertStatus(service, "PUT", path, 200, restored[f"objects/{service}"])
                status, body = target.request(service, "GET", path)
                require(status == 200 and digest(body) == expected, f"Restored file differs for {service}")
                target.assertStatus(None, "GET", path, 403)
                for other in BUCKETS.keys() - {service}:
                    target.assertStatus(other, "GET", path, 403)
            print(f"Restored 3 database references and 3 matching objects; 3 anonymous and 6 cross-bucket reads denied. "
                  f"Restore including stack startup: {time.monotonic() - restore_start:.1f}s.", flush=True)
    print(f"Both isolated stacks, encrypted fixture and temporary keys removed. Fixture elapsed: {time.monotonic() - start:.1f}s.", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--age", required=True, type=Path)
    parser.add_argument("--age-keygen", required=True, type=Path)
    args = parser.parse_args()
    context = checked("docker", "context", "show", label="Read Docker context").decode().strip()
    host = checked("docker", "context", "inspect", context, "--format", "{{.Endpoints.docker.Host}}",
                   label="Check Docker endpoint").decode().strip()
    require(host.startswith(("npipe:////./pipe/", "unix:///")), "A local Docker endpoint is required")
    docker = ("docker", "--context", context)
    for image in (DATABASE_IMAGE, STORAGE_IMAGE):
        checked(*docker, "image", "inspect", image, label=f"Verify locally cached {image}")
    run_drill(docker, str(args.age.resolve(strict=True)), str(args.age_keygen.resolve(strict=True)))


if __name__ == "__main__":
    main()
