"""Exercise the pinned local SeaweedFS image with dummy files only; never pull images."""

import datetime
import hashlib
import hmac
import http.client
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
import unittest
import uuid
from urllib.parse import quote


ROOT = Path(__file__).resolve().parents[1]
IMAGE = "chrislusf/seaweedfs:4.58"
BUCKETS = {
    "EXPERT": "caps-expert-evidence",
    "WORKFLOW": "caps-review-attachments",
    "INGESTION": "caps-knowledge",
}
KEYS = {
    name: (f"dummy-{name.lower()}-access-123456", f"dummy-{name.lower()}-secret-12345678901234567890")
    for name in [*BUCKETS, "BOOTSTRAP"]
}


def command(*args, **kwargs):
    return subprocess.run(args, text=True, capture_output=True, **kwargs)


def shell():
    git_bash = Path(r"C:\Program Files\Git\bin\bash.exe")
    return str(git_bash) if os.name == "nt" and git_bash.exists() else "sh"


def render(path, overrides=None, replace=False):
    env = dict(os.environ)
    for name, pair in KEYS.items():
        for kind, value in zip(("ACCESS", "SECRET"), pair):
            env[f"SEAWEEDFS_{name}_{kind}_KEY"] = value
    env.update(overrides or {})
    return command(shell(), str(ROOT / "scripts/render-s3-config.sh"),
                   path.as_posix(), *(["--replace"] if replace else []), env=env)


class StorageIsolationTests(unittest.TestCase):
    def test_compose_models_with_dummy_environment(self):
        files = [ROOT / name for name in ("docker-compose.yml", "docker-compose.prod.yml", "docker-compose.tailscale-be.yml")]
        names = set(re.findall(r"\$\{([A-Za-z_][A-Za-z0-9_]*)", "\n".join(p.read_text() for p in files)))
        env = {**os.environ, **{name: "dummy-" + name.lower() for name in names}}
        env.update({"TAILSCALE_VPS_IP": "100.64.0.2", "APP_DOMAIN": "example.invalid"})
        with tempfile.TemporaryDirectory(prefix="caps-compose-dummy-") as folder:
            dummy = Path(folder) / "dummy.env"
            dummy.write_text("\n".join(f"{name}={env[name]}" for name in sorted(names)))
            for model in ((files[0],), (files[1],), (files[1], files[2])):
                args = ["docker", "compose", "--env-file", str(dummy)]
                for path in model:
                    args.extend(("-f", str(path)))
                result = command(*args, "config", "--format", "json", env=env)
                self.assertEqual(result.returncode, 0, result.stderr)
                config = json.loads(result.stdout)
                services = config["services"]
                self.assertIn("-ip.bind=127.0.0.1", services["seaweedfs"]["command"])
                self.assertIn("-s3.ip.bind=0.0.0.0", services["seaweedfs"]["command"])
                for service in ("expert", "workflow", "ingestion"):
                    if service in services:
                        configured = services[service]["environment"]
                        self.assertEqual(configured["Storage__CreateBucket"].lower(), "false")
                        for kind in ("Access", "Secret"):
                            self.assertEqual(configured[f"Storage__{kind}Key"], env[f"SEAWEEDFS_{service.upper()}_{kind.upper()}_KEY"])
                        self.assertNotIn(env["SEAWEEDFS_BOOTSTRAP_SECRET_KEY"], configured.values())
                bootstrap = services["seaweedfs-init"]["environment"]
                self.assertEqual(bootstrap["AWS_SECRET_ACCESS_KEY"], env["SEAWEEDFS_BOOTSTRAP_SECRET_KEY"])
                for port in services["seaweedfs"].get("ports", []):
                    self.assertEqual(port["host_ip"], "127.0.0.1")
                    self.assertEqual(port["target"], 8333)
                if model[0] == files[0]:
                    for port in services["postgres"].get("ports", []):
                        self.assertEqual(port["host_ip"], "127.0.0.1")

    def test_provisioner_is_idempotent_and_bounded(self):
        with tempfile.TemporaryDirectory(prefix="caps-bootstrap-dummy-") as folder:
            directory = Path(folder)
            aws = directory / "aws"
            aws.write_text('''#!/bin/sh
echo call >> "$CAPS_TEST_STATE/calls"
for last do :; done
case "$*" in
  *"s3api head-bucket"*) test -f "$CAPS_TEST_STATE/$last" ;;
  *"s3api create-bucket"*) [ "${CAPS_TEST_DENY:-}" != yes ] && touch "$CAPS_TEST_STATE/$last" ;;
  *) exit 99 ;;
esac
''')
            sleep = directory / "sleep"
            sleep.write_text("#!/bin/sh\nexit 0\n")
            for executable in (aws, sleep):
                executable.chmod(0o700)
            env = {**os.environ, "PATH": str(directory) + os.pathsep + os.environ["PATH"],
                   "CAPS_TEST_STATE": directory.as_posix()}
            script = str(ROOT / "scripts/init-storage.sh")
            for _ in range(2):
                result = command(shell(), script, env=env)
                self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(len((directory / "calls").read_text().splitlines()), 12)
            self.assertTrue((directory / "caps-expert-identity").is_file())
            # Deny against a separate, empty dummy state; no real AWS CLI is invoked.
            denied = directory / "denied"
            denied.mkdir()
            result = command(shell(), script, env={**env, "CAPS_TEST_STATE": denied.as_posix(), "CAPS_TEST_DENY": "yes"})
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(len((denied / "calls").read_text().splitlines()), 60)

    def test_generator_rejects_invalid_keys_and_preserves_existing_file(self):
        with tempfile.TemporaryDirectory(prefix="caps-storage-generator-") as folder:
            path = Path(folder) / "s3.json"
            result = render(path)
            self.assertEqual(result.returncode, 0, result.stderr)
            original = path.read_bytes()
            self.assertEqual(len(json.loads(original)["identities"]), 4)
            self.assertNotEqual(render(path).returncode, 0)
            cases = [
                {"SEAWEEDFS_EXPERT_SECRET_KEY": ""},
                {"SEAWEEDFS_WORKFLOW_ACCESS_KEY": KEYS["EXPERT"][0]},
                {"SEAWEEDFS_WORKFLOW_SECRET_KEY": KEYS["EXPERT"][1]},
                {"SEAWEEDFS_EXPERT_SECRET_KEY": 'invalid"json-key-12345678901234567890'},
                {"SEAWEEDFS_EXPERT_SECRET_KEY": "change-me-not-a-real-secret-1234567890"},
            ]
            for overrides in cases:
                with self.subTest(overrides=list(overrides)):
                    result = render(path, overrides, replace=True)
                    self.assertNotEqual(result.returncode, 0)
                    self.assertEqual(path.read_bytes(), original)
                    for pair in KEYS.values():
                        for value in pair:
                            self.assertNotIn(value, result.stdout + result.stderr)
            self.assertEqual(render(path, replace=True).returncode, 0)
            self.assertEqual(path.read_bytes(), original)
            checked = command(shell(), str(ROOT / "scripts/render-s3-config.sh"), path.as_posix(), "--check",
                              env={**os.environ, **{f"SEAWEEDFS_{name}_{kind}_KEY": value
                                   for name, pair in KEYS.items() for kind, value in zip(("ACCESS", "SECRET"), pair)}})
            self.assertEqual(checked.returncode, 0, checked.stderr)
            sample = json.loads((ROOT / "seaweedfs/s3.json.example").read_text())
            actual = json.loads(original)
            for expected, generated in zip(sample["identities"], actual["identities"]):
                self.assertEqual(expected["name"], generated["name"])
                self.assertEqual(expected["actions"], generated["actions"])

    def test_real_s3_permission_matrix(self):
        # No compose, real env files, existing containers, volumes or external endpoints are used.
        inspected = command("docker", "image", "inspect", IMAGE, "--format", "{{.Id}}")
        self.assertEqual(inspected.returncode, 0, "Pinned image must already exist; pulling is prohibited")
        suffix = uuid.uuid4().hex[:12]
        name, network = f"caps-fix02-test-{suffix}", f"caps-fix02-net-{suffix}"
        created_network = created_container = False
        with tempfile.TemporaryDirectory(prefix="caps-storage-isolation-") as folder:
            path = Path(folder) / "s3.json"
            self.assertEqual(render(path).returncode, 0)
            try:
                # A dedicated bridge publishes only loopback; the test only calls that endpoint.
                # Docker Desktop does not publish ports on an internal-only network.
                result = command("docker", "network", "create", network)
                self.assertEqual(result.returncode, 0, result.stderr)
                created_network = True
                result = command(
                    "docker", "run", "--pull=never", "-d", "--name", name,
                    "--network", network, "-p", "127.0.0.1::8333", "-p", "127.0.0.1::8888",
                    "--tmpfs", "/data:rw,size=512m", "--mount",
                    f"type=bind,src={folder},dst=/config,readonly", IMAGE,
                    "server", "-dir=/data", "-s3", "-s3.config=/config/s3.json",
                    "-ip=127.0.0.1", "-ip.bind=127.0.0.1", "-s3.ip.bind=0.0.0.0", "-volume.max=30",
                    "-master.volumeSizeLimitMB=8", "-volume.fileSizeLimitMB=8",
                )
                self.assertEqual(result.returncode, 0, result.stderr)
                created_container = True
                port_result = command("docker", "port", name, "8333/tcp")
                self.assertEqual(port_result.returncode, 0, port_result.stderr)
                self.port = int(port_result.stdout.strip().rsplit(":", 1)[1])
                for attempt in range(60):
                    try:
                        if self.request("BOOTSTRAP", "PUT", "/" + BUCKETS["EXPERT"])[0] == 200:
                            break
                    except (OSError, http.client.HTTPException):
                        pass
                    time.sleep(0.5)
                else:
                    self.fail("Isolated storage did not become ready: " + command("docker", "logs", "--tail", "8", name).stderr)
                for bucket in (*BUCKETS.values(), "caps-expert-identity"):
                    # Head-then-create matches the provisioning script and is idempotent.
                    if self.request("BOOTSTRAP", "HEAD", "/" + bucket)[0] != 200:
                        self.assertStatus("BOOTSTRAP", "PUT", "/" + bucket, 200)
                    self.assertStatus("BOOTSTRAP", "HEAD", "/" + bucket, 200)
                payload = b"FICTIONAL TAX DOCUMENT - NO PERSONAL DATA"
                identity = "/caps-expert-identity/identity/dummy-file.txt"
                self.assertStatus("EXPERT", "PUT", identity, 200, payload)
                self.assertEqual(self.request("EXPERT", "GET", identity), (200, payload))
                # Bootstrap is a bucket administrator, not an application identity.
                self.assertStatus(None, "GET", identity, 403)
                for other in ("WORKFLOW", "INGESTION"):
                    for method in ("GET", "PUT", "DELETE"):
                        self.assertStatus(other, method, identity, 403, payload if method == "PUT" else b"")
                self.assertStatus("EXPERT", "PUT", "/caps-expert-identity/experts/mock", 403, payload)
                self.assertStatus("EXPERT", "GET", "/caps-expert-identity?list-type=2", 403)
                self.assertStatus("EXPERT", "DELETE", identity, 204)
                for service, bucket in BUCKETS.items():
                    prefix = {"EXPERT": "experts", "WORKFLOW": "documents", "INGESTION": "knowledge"}[service]
                    own = f"/{bucket}/{prefix}/dummy-file.txt"
                    self.assertStatus(service, "PUT", own, 200, payload)
                    status, body = self.request(service, "GET", own)
                    self.assertEqual((status, body), (200, payload))
                    self.assertStatus(service, "HEAD", own, 200)
                    prefixes = {"EXPERT": ("experts", "violations"), "WORKFLOW": ("documents", "review-cases", "templates"), "INGESTION": ("knowledge",)}
                    for allowed in prefixes[service]:
                        extra = f"/{bucket}/{allowed}/other-dummy.txt"
                        self.assertStatus(service, "PUT", extra, 200, payload)
                        self.assertEqual(self.request(service, "GET", extra), (200, payload))
                        self.assertStatus(service, "DELETE", extra, 204)
                    self.assertStatus(service, "PUT", f"/{bucket}/unapproved/file.txt", 403, payload)
                    for other in BUCKETS.values():
                        if other == bucket:
                            continue
                        for method in ("GET", "PUT", "DELETE"):
                            self.assertStatus(service, method, f"/{other}/{prefix}/dummy-file.txt", 403, payload if method == "PUT" else b"")
                        self.assertStatus(service, "GET", f"/{other}?list-type=2", 403)
                    for method, target in [
                        ("PUT", f"/{bucket}"), ("DELETE", f"/{bucket}"),
                        ("GET", f"/{bucket}?list-type=2"),
                        ("PUT", f"/{bucket}?policy"), ("DELETE", f"/{bucket}?policy"),
                        ("PUT", f"/{bucket}?policy&prefix={prefix}/dummy-file.txt"),
                        ("PUT", f"/{bucket}?acl"), ("PUT", f"/{bucket}?tagging"),
                        ("PUT", "/caps-unapproved-bucket"),
                    ]:
                        self.assertStatus(service, method, target, 403)
                    # Some releases return an empty filtered ListBuckets rather than 403.
                    status, body = self.request(service, "GET", "/")
                    self.assertIn(status, (200, 403))
                    for other in BUCKETS.values():
                        self.assertNotIn(other.encode(), body)
                    self.assertStatus(None, "GET", own, 403)
                    self.assertStatus("OLD", "GET", own, 403)
                    self.assertStatus("BAD_SIGNATURE", "GET", own, 403)
                    self.assertStatus(service, "DELETE", own, 204)
                    self.assertStatus(service, "GET", own, 404)
                self.assertStatus("BOOTSTRAP", "PUT", "/caps-unapproved-bucket", 403)
                # Even an explicitly published Filer test port cannot reach its loopback listener.
                filer_port = int(command("docker", "port", name, "8888/tcp").stdout.strip().rsplit(":", 1)[1])
                connection = http.client.HTTPConnection("127.0.0.1", filer_port, timeout=2)
                try:
                    with self.assertRaises((OSError, http.client.HTTPException)):
                        connection.request("GET", "/buckets/" + BUCKETS["EXPERT"])
                        connection.getresponse()
                finally:
                    connection.close()
                print("Verified Get/Put/Head/Delete, all 6 cross-bucket pairs, bucket administration, anonymous/old/wrong keys; dummy data only.")
                print("Test image:", inspected.stdout.strip())
            except Exception:
                if created_container:
                    logs = command("docker", "logs", "--tail", "12", name)
                    print(logs.stdout + logs.stderr)
                raise
            finally:
                if created_container:
                    result = command("docker", "rm", "-f", name)
                    self.assertEqual(result.returncode, 0, "Failed to remove isolated test container")
                if created_network:
                    result = command("docker", "network", "rm", network)
                    self.assertEqual(result.returncode, 0, "Failed to remove isolated test network")

    def assertStatus(self, identity, method, target, expected, payload=b""):
        status, _ = self.request(identity, method, target, payload)
        self.assertEqual(status, expected, f"{identity} {method} {target}: expected {expected}, got {status}")

    def request(self, identity, method, target, payload=b""):
        host = f"127.0.0.1:{self.port}"
        headers = {"Host": host}
        if identity:
            key, secret = KEYS.get(identity, ("dummy-revoked-old-access", "dummy-revoked-old-secret"))
            if identity == "BAD_SIGNATURE":
                key, secret = KEYS["EXPERT"][0], "dummy-wrong-signing-secret"
            now = datetime.datetime.now(datetime.timezone.utc)
            stamp, day = now.strftime("%Y%m%dT%H%M%SZ"), now.strftime("%Y%m%d")
            digest = hashlib.sha256(payload).hexdigest()
            headers.update({"x-amz-date": stamp, "x-amz-content-sha256": digest})
            path, _, query = target.partition("?")
            canonical_query = "&".join(sorted(part if "=" in part else part + "=" for part in query.split("&") if part))
            signed = "host;x-amz-content-sha256;x-amz-date"
            canonical = "\n".join((method, quote(path, safe="/-_.~"), canonical_query,
                                   f"host:{host}\nx-amz-content-sha256:{digest}\nx-amz-date:{stamp}\n", signed, digest))
            scope = f"{day}/us-east-1/s3/aws4_request"
            string_to_sign = "\n".join(("AWS4-HMAC-SHA256", stamp, scope, hashlib.sha256(canonical.encode()).hexdigest()))
            signing = ("AWS4" + secret).encode()
            for part in (day, "us-east-1", "s3", "aws4_request"):
                signing = hmac.new(signing, part.encode(), hashlib.sha256).digest()
            signature = hmac.new(signing, string_to_sign.encode(), hashlib.sha256).hexdigest()
            headers["Authorization"] = f"AWS4-HMAC-SHA256 Credential={key}/{scope}, SignedHeaders={signed}, Signature={signature}"
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=15)
        try:
            connection.request(method, target, body=payload, headers=headers)
            response = connection.getresponse()
            return response.status, response.read()
        finally:
            connection.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
