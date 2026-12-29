# Docker

Local infrastructure and production container orchestration for Caps-Shared Hub.

## Files

| File | Purpose |
|---|---|
| `docker-compose.yml` | Local development infrastructure + `auth`, `expert` and `gateway` |
| `docker-compose.prod.yml` | Full Production stack behind Caddy HTTPS reverse proxy |
| `docker-compose.gpu.yml` | Optional NVIDIA GPU passthrough override for `ollama` |
| `docker-compose.tailscale-be.yml` | Hybrid override: runs full BE + AI Docker on local GPU PC (exposes `gateway:5190`, disables `caddy`/`frontend`/`ollama`) for VPS Tailscale reverse proxy |
| `Dockerfile.service` | Multi-stage image for any .NET 9 microservice |
| `Dockerfile.migrator` | Builds EF Core migration bundles for the 6 database services |
| `caddy/Caddyfile` | TLS reverse proxy routing `/*` to `frontend` and `/api/*` to `gateway` |
| `.env.example` | Required environment variables; copy to `.env` (gitignored) and replace placeholders |
| `postgres/init-service-roles.sh` | Initializes all 6 service roles on a fresh Postgres volume |
| `postgres/sync-roles.sh` | Idempotently adds missing service roles to an existing Postgres volume |
| `secrets/seaweedfs-s3.json` | Generated, gitignored per-service S3 credentials; never commit |
| `seaweedfs/s3.json.example` | Template for production S3 credentials (`secrets/seaweedfs-s3.json`) |
| `scripts/init-vps.sh` | Generates missing JWT/S3 files from `.env`; validates existing S3 config without overwriting |
| `scripts/render-s3-config.sh` | Validates and atomically renders separate runtime/bootstrap identities; explicit rotation with `--replace` |
| `scripts/init-storage.sh` | Bounded, idempotent provisioning with bootstrap credentials only |
| `scripts/test-storage-isolation.py` | Dummy-data generator and real S3 authorization checks using an already installed 3.97 image |
| `scripts/run-migrations.sh` | Runs the 6 EF Core migration bundles sequentially using each service role |

## Infrastructure only (usual development setup)

~~~powershell
Copy-Item docker\.env.example docker\.env      # first time; change the passwords
sh docker/scripts/init-vps.sh                  # Git Bash; fill all four S3 pairs first
docker compose -f docker/docker-compose.yml up -d postgres redis rabbitmq mailpit seaweedfs seaweedfs-init
~~~

| Service | Address |
|---|---|
| Postgres | `localhost:5432` (admin `postgres`, password from `.env`; each service has its own role) |
| Redis | `localhost:6379` |
| RabbitMQ | `localhost:5672`, management UI http://localhost:15672 (`guest` / `guest`) |
| Mailpit | SMTP `localhost:1025`, inbox http://localhost:8025 |
| SeaweedFS | S3 API http://localhost:8333 |

## Production deployment (VPS)

1. Copy `.env.example` to `.env` on the VPS and fill real secrets (`APP_DOMAIN`, passwords, SMTP, PayOS, internal keys).
2. Run `./scripts/init-vps.sh` to create `secrets/jwt-signing-key.pem` and `secrets/seaweedfs-s3.json`.
3. Pull images, run EF migrations, and start the stack:

~~~sh
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d --wait postgres redis rabbitmq
docker compose -f docker-compose.prod.yml exec -T postgres /usr/local/bin/sync-roles.sh
docker compose -f docker-compose.prod.yml up -d seaweedfs seaweedfs-init qdrant ollama
docker compose -f docker-compose.prod.yml run --rm migrator
docker compose -f docker-compose.prod.yml up -d --remove-orphans
~~~

On a GPU-enabled VPS, pass `-f docker-compose.gpu.yml` alongside `-f docker-compose.prod.yml`.

## Hybrid mode (VPS Caddy/FE + Tailscale + Local PC BE Docker)

When the VPS only serves the static Frontend and terminates HTTPS via Caddy while the full Backend + AI stack runs on a local GPU PC over Tailscale:

1. On the local PC (`BE/docker/`), copy `.env.example` to `.env`, set `APP_DOMAIN`, `TAILSCALE_VPS_IP`, DB/broker passwords, internal keys, SMTP, and PayOS secrets, then generate secrets with `sh ./scripts/init-vps.sh` (Git Bash).
2. Build the local parser and launcher, pull the BE images, sync DB roles, apply EF migrations, and start the stack using `docker-compose.tailscale-be.yml`:

~~~powershell
./scripts/build-file-workers.ps1 -PythonOnly
docker compose -f docker-compose.prod.yml -f docker-compose.tailscale-be.yml build crawler-launcher
docker compose -f docker-compose.prod.yml -f docker-compose.tailscale-be.yml pull --ignore-buildable
docker compose -f docker-compose.prod.yml -f docker-compose.tailscale-be.yml up -d --wait postgres redis rabbitmq
docker compose -f docker-compose.prod.yml -f docker-compose.tailscale-be.yml exec -T postgres /usr/local/bin/sync-roles.sh
docker compose -f docker-compose.prod.yml -f docker-compose.tailscale-be.yml up -d seaweedfs seaweedfs-init qdrant
docker compose -f docker-compose.prod.yml -f docker-compose.tailscale-be.yml run --rm migrator
docker compose -f docker-compose.prod.yml -f docker-compose.tailscale-be.yml up -d --remove-orphans
~~~

3. Ensure Windows Firewall allows TCP `5190` from the VPS Tailscale IP (`TAILSCALE_VPS_IP`), and keep Ollama (`qwen3:8b` + `bge-m3:latest`) running on the Windows host (`http://localhost:11434`).

### Hybrid ingestion checks

Open [Qdrant](http://127.0.0.1:6333/dashboard/) on the Docker host. Port 6333 is bound to loopback. The AI service connects over the Compose network at `http://qdrant:6333`.

The trusted `crawler-launcher` has control of the local Docker engine through its socket. It has no network and accepts only crawler operations over a private Unix socket. Keep the Docker socket out of the crawler and parser containers. Each job uses the local `caps-file-python:fix03d` image pinned at launcher startup. Recreate the launcher after rebuilding that image.

To update only the parser on a running stack, include the same local override files used at startup and wait for any active crawl to finish. From `BE/docker` run

~~~powershell
./scripts/build-file-workers.ps1 -PythonOnly
$compose = @('compose', '-f', 'docker-compose.prod.yml', '-f', 'docker-compose.tailscale-be.yml')
if (Test-Path ./docker-compose.ai-port.yml) { $compose += @('-f', 'docker-compose.ai-port.yml') }
docker @compose up -d --build --no-deps --force-recreate --wait crawler-launcher
docker @compose up -d --no-deps --force-recreate --wait crawler-worker
Invoke-RestMethod http://127.0.0.1:6333/healthz
~~~

For uploads already marked `FILE_WORKER_UNAVAILABLE`, request reprocessing before approval. Only documents in `INDEX_FAILED` can use `retry-index`.

## Important production notes

- **No automatic migrations in Production:** Services migrate schemas only in Development (`MigrateInDevelopment`). Always run `migrator` before starting updated application containers.
- **Durable Data Protection keys:** Both `auth` (`auth_keys`) and `billing` (`billing_keys`) persist encryption keys in Docker volumes. Back up these volumes together with `secrets/jwt-signing-key.pem`, `postgres_data`, `qdrant_data`, and `seaweedfs_data`.
- **Pre-created S3 buckets:** `expert`, `ingestion`, and `workflow` forbid `Storage:CreateBucket=true` outside Development. `seaweedfs-init` creates `caps-expert-evidence`, `caps-knowledge`, and `caps-review-attachments` automatically before APIs start.
- **Real client IPs & cookies:** Caddy (`172.28.0.5`) terminates TLS on a single domain (`https://$APP_DOMAIN`), proxies `/api/*` to Gateway (`172.28.0.10`), and preserves `X-Forwarded-For` so rate limits and `SameSite=Strict; Secure` refresh cookies work properly.
- **Exec form entrypoint:** `Dockerfile.service` symlinks `<APP_NAME>.dll` to `service.dll` and uses `ENTRYPOINT ["dotnet", "service.dll"]`. Do not switch to a shell entrypoint because `/bin/sh` strips environment variables containing `-` (such as YARP's `ReverseProxy__Clusters__auth-cluster__...`).

## Adding a service role to an existing Postgres volume

Run `sync-roles.sh` inside the running Postgres container after updating `.env`:

~~~sh
docker compose -f docker-compose.prod.yml exec postgres /usr/local/bin/sync-roles.sh
~~~


## Storage credential isolation (FIX-02)

The generated configuration grants runtime credentials object access only:

| Identity | Allowed object paths | Rights |
|---|---|---|
| expert | `caps-expert-evidence/experts/*`, `caps-expert-evidence/violations/*` | Read, Write (includes object deletion) |
| workflow | `caps-review-attachments/documents/*`, `caps-review-attachments/review-cases/*`, `caps-review-attachments/templates/*` | Read, Write |
| ingestion | `caps-knowledge/knowledge/*` | Read, Write |
| bootstrap | The three exact bucket names | Bucket-scoped Admin for provisioning; do not give this pair to application services |

Runtime identities have no List, Admin or bucket-root Write. Do not replace object scopes with `Write:bucket` or `Write:bucket/*`: bucket configuration endpoints also use Write, and the root object can be `/`. Keep existing bucket names/object keys. New object prefixes require an explicit policy review.

Sources to compare against the installed image: [authorization](https://github.com/seaweedfs/seaweedfs/blob/76452ab59/weed/s3api/auth_credentials.go) and [route actions](https://github.com/seaweedfs/seaweedfs/blob/76452ab59/weed/s3api/s3api_server.go). Verify with the real image as well; client mocks cannot prove storage authorization.

Use `SEAWEEDFS_{EXPERT,WORKFLOW,INGESTION,BOOTSTRAP}_{ACCESS,SECRET}_KEY` in the private `.env`. Use independently generated random values, not the example placeholders: access keys must be at least 16 characters, secrets at least 32; supported characters are letters, digits, `_`, `+`, `=`, `/`, `-`. Never pass them on the command line or copy them into chat/logs. The renderer rejects missing, duplicate and placeholder values and preserves the previous config on validation failure. `--check` compares without printing credentials; `--replace` explicitly replaces an existing file. A strict comparison can reject a manually reformatted equivalent file; reconcile during planned rotation, not by disabling the check.

For host-run .NET services, configure each service with its own Storage:AccessKey/SecretKey through its existing private settings mechanism and set Storage:CreateBucket=false. Provision first; do not keep legacy development credentials or enable bucket creation to work around a denial. The compose expert service waits for successful provisioning. No application code or DB schema changes are needed.

Both compose models bind SeaweedFS internal listeners to container loopback (`-ip=127.0.0.1 -ip.bind=127.0.0.1`) and expose only its S3 listener to the container network (`-s3.ip.bind=0.0.0.0`). This is required because S3 authentication does not protect Filer/volume protocols. The test verifies S3 still works and even an explicitly published test Filer port cannot be reached. Development also publishes S3/PostgreSQL on host 127.0.0.1 only and no Filer port. Verify the final deployed listeners/firewall separately; container/host root compromise is outside this boundary. The hybrid Tailscale gateway binding is unchanged pending an approved interface/ACL decision.

### Existing environment rotation (separate operational action)

Do not run these steps automatically or against production as part of repository validation.

1. Identify all callers, the merged compose topology and the installed image. Back up the old configuration securely and prepare a maintenance window. Do not copy user files or change DB/object paths.
2. Prepare four independent pairs in the secret store/private env. This renderer produces the final isolated policy and intentionally does not retain the shared identity. It does not promise live reload or a rolling zero-downtime transition.
3. Stop affected application traffic during maintenance. With the private env exported in a trusted shell, explicitly render `sh scripts/render-s3-config.sh secrets/seaweedfs-s3.json --replace`. Do not enable shell tracing. Recreate the storage container to ensure an atomically replaced bind-mounted file is remounted; do not assume a simple restart reloads the new inode.
4. Provision with bootstrap, configure/recreate all three services with their own credentials, then check upload/read/delete and cross-bucket denial using dedicated fictional files. Validate merged mounts and endpoint exposure. No bootstrap pair may appear in app environments.
5. Verify the old shared key is rejected by storage, then remove its remaining env/secret-store copies and restore traffic. Changing only an app environment does not revoke the key in storage. Do not mark a live environment secured from isolated test results.
6. If validation fails, retain maintenance and restore a known-good **isolated** configuration. Do not automatically restore the broad shared identity. Plan any temporary exception explicitly with an owner and deadline; suspected leaked keys require incident response.

CD runs the init/validation script even when files already exist, so a legacy config or mismatched env stops deployment rather than silently preserving broad access. Deploying this repository change requires the rotation above first.

### Dummy-data verification

From the repository root, run `python BE/docker/scripts/test-storage-isolation.py`. Requires Python standard library, sh (Git Bash on Windows), Docker and a **preinstalled** `chrislusf/seaweedfs:3.97` image. No packages or images are downloaded. The script uses dummy keys, a dedicated container/network, a dynamic loopback S3 port and tmpfs data; it cleans up its container/network and does not read `.env`, existing storage config or real volumes. It tests authorization at S3, not all application upload flows or actual firewall reachability.

### Approved backup restore (FIX-05)

The System Admin approves the restore. Vương runs the backup and restore with the infrastructure permissions granted for the operation. Keep the System Admin's signing key separate from the age decryption identity. The backup job receives only the public age recipients. Keep the age identity in the recovery vault, store the encrypted bundle separately, and record who retrieved the identity and why.

Use Python 3.12, age and OpenSSH `ssh-keygen`. Provision the restore runner and its private staging parent on the infrastructure host. Pin an administrator-managed OpenSSH allowed-signers file with the `system-admin` principal, the approval public key and the `shared-hub-fix05-restore` namespace. For live restores, the restricted launcher supplies the fixed allowed-signers path and the approved target. The operator must be unable to replace that file or override the launcher settings. File and vault permissions are enforced by the host. On Windows, apply a private ACL to the staging parent before use.

1. When a backup is authorized, stop writes at a common checkpoint. Capture PostgreSQL with `pg_dump -Fc`, globals with `pg_dumpall --globals-only --no-role-passwords`, and the stopped SeaweedFS data volume as a tar file. Keep secret mounts and key directories outside the exports, and protect access to the staged files. Use a new bundle path on a filesystem that supports hard links.
2. Vương packages the exports on the infrastructure host. Run the examples from `BE/docker` with fixture paths and identifiers.

   ```text
   python scripts/fix05-backup.py pack --checkpoint-id fix05-fixture --environment fixture --captured-at 2026-12-18T09:00:00Z --postgres-dump exports/postgres.dump --postgres-globals exports/postgres-globals.sql --seaweedfs-tar exports/seaweedfs.tar --recipients-file public-recipients.txt --output backups/fix05-fixture.age
   ```

3. The System Admin reviews the checkpoint, the SHA-256 of the encrypted bundle and the requested restore target. Save an approval as UTF-8 JSON with `checkpointId`, `backupSha256` (lowercase hex), `target` and `expiresAt` (ISO 8601 with time zone). Sign that file on the approving host with `ssh-keygen -Y sign -f <approval-signing-key> -n shared-hub-fix05-restore approval.json`. Keep the signed file and its detached signature as evidence of approval.
4. Vương stages the restore with the approved target and the identity issued from the separate vault. The restore output directory must be new and its parent must be private.

   ```text
   python scripts/fix05-backup.py stage --bundle backups/fix05-fixture.age --approval approval.json --signature approval.json.sig --allowed-signers approved-config/restore-signers --identity separate-vault-mount/restore-identity.txt --target fixture-restore --output private-staging/fixture-restore
   ```

5. Use the staged files only when `restore-ready.json` is present, the approval remains valid and the target matches. Review the globals and the SeaweedFS snapshot before applying them with the infrastructure restore procedure. Stage and verify on a separate target before opening writes. The tool prepares files for restoration and does not run `pg_restore`, write to a live volume or provision access. The older FIX-05C ZIP uses its existing restore procedure.

[age options](https://manpages.debian.org/unstable/age/age.1.en.html) · [OpenSSH signature verification](https://man.openbsd.org/ssh-keygen)

### Dispute audit archive (FIX-07)

- Use a separate archive host with a persistent SeaweedFS data volume. Keep Filer and the other SeaweedFS administrative endpoints private to that host. The Notification service receives only the append endpoint and its write key.
- On the archive host, inject `DISPUTE_AUDIT_ARCHIVE_WRITE_KEY` through the secret store and run `python scripts/dispute-audit-archive.py serve --index /var/lib/caps-audit/events.sqlite3`. Run a single writer and persist the index alongside the archive service state. The index stores identifiers and digests. The records themselves are in SeaweedFS. Expose the loopback writer through a TLS reverse proxy limited to Notification, with no route to Filer.
- Set `SensitiveAudit__ArchiveUrl` to the TLS origin and `SensitiveAudit__ArchiveWriteKey` to the matching key in Notification. Leave the URL unset where the archive is inactive. The consumer submits the minimized copy of new Workflow dispute-file access events before recording them in Notification. Temporary archive failures retry. Monitor the audit consumer's error queue and redeliver failed messages after the archive recovers. Existing rows and other classes of audit events are outside this copy path.
- For recovery on the archive host, run `python scripts/dispute-audit-archive.py read <case-id>` to look up that case without PostgreSQL, or add `<event-id>` to read one entry. This is an infrastructure operation. The Shared Hub dispute workflow continues to use Minh's existing System Admin account.

### Original dispute audit tables (FIX-07)

After both services have migrated their tables and `SensitiveAudit:RetentionEnabled` is off in Workflow and Notification, a database administrator can apply `postgres/db/dispute-audit-acl.sql` to the intended database. This is an explicit, repeatable operation. The script assigns ownership of the two audit tables and their enclosing schemas to `caps_audit_owner`, a role with no login. This prevents the service roles from removing their audit tables by dropping the enclosing schema. Each service retains `SELECT` and `INSERT` on its own audit table and `USAGE` and `CREATE` in its schema for ordinary service objects. The usual role sync preserves those audit owners.

Coordinate future migrations that change either protected table with the database administrator. The ordinary migration credentials cannot change those tables. Leave automatic audit cleanup off until the separate retention policy and its database permissions are approved.

### Dispute audit hold checks (FIX-07)

Workflow reports a hold for an open dispute, a case on its `SensitiveAudit:HeldRecordIds` list, or an unknown case. Notification reads that decision using `SensitiveAudit:WorkflowUrl` and `SensitiveAudit:WorkflowHoldKey` (the Workflow `InternalApi:Key`), and counts only its Workflow access records for that case. If Workflow cannot confirm the decision, Notification reports that the records must be retained. These read-only checks require the receiving service's internal key and stay off Gateway.

Leave `SensitiveAudit:RetentionEnabled` off in both services. Closing the dispute changes the active hold decision and does not delete a record. Notification's age-based job and intake filter exclude Workflow dispute-access events. Coordinated deletion and the final FIX-06 hold lifecycle need to be in place before applying any retention schedule to these events.

### Read-only dispute audit retention preview (FIX-07)

Export the approved case IDs from an authorized PostgreSQL session with `psql -X -qAt -v case_ids="<case-id>,<case-id>" -f postgres/db/dispute-audit-inventory.sql`. The export uses a read-only transaction and contains event IDs, case IDs, timestamps and pending-outbox state. Save it as UTF-8 JSON.

Provide an approved classification JSON with a top-level `cases` map. Each case ID maps to `records` (event IDs mapped to arrays of `security`, `evidence` and/or `pol-aud`) and an optional `settledAt` ISO 8601 timestamp with a time zone. The evidence group requires a verified settlement timestamp. The preview does not infer accounting classifications. Retain records subject to separate statutory retention outside the supported groups until reviewed.

On a host authorized to read the Filer, supply Workflow's internal key through `DISPUTE_AUDIT_HOLD_KEY`. Run `python scripts/dispute-audit-preview.py --db-inventory <inventory.json> --classification <classification.json> --workflow-url <origin> --filer-url <origin> --as-of <timestamp>`. This command reads current holds and compares the same event in Workflow, Notification and SeaweedFS. Missing copies, pending outbox, unconfirmed holds, unclassified events and unverified dates are excluded. The latest applicable deadline wins. Calendar years are counted in Vietnam time.

The report contains only IDs, source names, reasons and deadlines. It does not delete anything or authorize deletion. Leave automatic retention off. Any later deletion flow must recheck the current D03 hold before deleting and coordinate all copies.

### Sensitive download alert recipients (FIX-07)

Configure `SensitiveAudit:AlertRecipients` in Notification as a list of designated account IDs, for example via `SensitiveAudit__AlertRecipients__0`. Auth checks that each recipient is active and has the `AUTHOR_REVIEWER` role. The account that generated the alert is excluded, and each eligible account receives one notice. The inbox also checks eligibility when serving saved notices. Access to original files and audit logs uses its existing authorization.

When alerts are enabled with `SensitiveAudit:DownloadAlertsEnabled`, Notification saves the audit alert even if no recipient is eligible. Configure `SensitiveAudit:AuthUrl` and set `SensitiveAudit:AuthLookupKey` to Auth's `InternalApi:Key`. If Auth cannot verify recipients, Notification keeps the audit record and skips those deliveries. An in-app notice contains only the triggering account's display name, observed time and distinct record count. If the name lookup alone fails, an eligible recipient sees an unnamed account.
