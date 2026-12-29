#!/bin/sh
# Render bucket-isolated SeaweedFS credentials without reading an env file.
set -eu
umask 077

if [ "$#" -lt 1 ] || [ "$#" -gt 2 ]; then
    echo "Usage: sh render-s3-config.sh OUTPUT [--replace|--check]" >&2
    exit 1
fi
output=$1
if [ "$#" -eq 2 ] && [ "$2" != "--replace" ] && [ "$2" != "--check" ]; then
    echo "Unknown option" >&2
    exit 1
fi
if [ -e "$output" ] && [ "$#" -eq 1 ]; then
    echo "Config exists; explicit --replace is required after planning credential rotation." >&2
    exit 1
fi

access_keys='|'
secret_keys='|'
for service in EXPERT WORKFLOW INGESTION BOOTSTRAP; do
    for kind in ACCESS SECRET; do
        name="SEAWEEDFS_${service}_${kind}_KEY"
        # Only fixed variable names are evaluated, never credential contents.
        eval 'value=${'"$name"'-}'
        case "$value" in
            ''|*[!a-zA-Z0-9_+=/-]*|change-me*|REPLACE*)
                echo "Missing, placeholder or unsupported credential: $name" >&2; exit 1 ;;
        esac
        if [ "$kind" = ACCESS ]; then
            [ "${#value}" -ge 16 ] || { echo "Credential too short: $name" >&2; exit 1; }
            case "$access_keys" in *"|$value|"*) echo "Duplicate access key" >&2; exit 1 ;; esac
            access_keys="$access_keys$value|"
        else
            [ "${#value}" -ge 32 ] || { echo "Credential too short: $name" >&2; exit 1; }
            case "$secret_keys" in *"|$value|"*) echo "Duplicate secret key" >&2; exit 1 ;; esac
            secret_keys="$secret_keys$value|"
        fi
    done
done

# The restricted alphabet makes JSON interpolation safe; all validation precedes writes.
tmp=$(mktemp "${output}.tmp.XXXXXX")
trap 'rm -f -- "$tmp"' EXIT HUP INT TERM
cat > "$tmp" <<EOF
{
  "identities": [
    {
      "name": "caps-expert",
      "credentials": [{"accessKey": "$SEAWEEDFS_EXPERT_ACCESS_KEY", "secretKey": "$SEAWEEDFS_EXPERT_SECRET_KEY"}],
      "actions": ["Read:caps-expert-evidence/experts/*", "Read:caps-expert-evidence/violations/*", "Write:caps-expert-evidence/experts/*", "Write:caps-expert-evidence/violations/*", "Read:caps-expert-identity/identity/*", "Write:caps-expert-identity/identity/*"]
    },
    {
      "name": "caps-workflow",
      "credentials": [{"accessKey": "$SEAWEEDFS_WORKFLOW_ACCESS_KEY", "secretKey": "$SEAWEEDFS_WORKFLOW_SECRET_KEY"}],
      "actions": ["Read:caps-review-attachments/documents/*", "Read:caps-review-attachments/review-cases/*", "Read:caps-review-attachments/templates/*", "Write:caps-review-attachments/documents/*", "Write:caps-review-attachments/review-cases/*", "Write:caps-review-attachments/templates/*"]
    },
    {
      "name": "caps-ingestion",
      "credentials": [{"accessKey": "$SEAWEEDFS_INGESTION_ACCESS_KEY", "secretKey": "$SEAWEEDFS_INGESTION_SECRET_KEY"}],
      "actions": ["Read:caps-knowledge/knowledge/*", "Write:caps-knowledge/knowledge/*"]
    },
    {
      "name": "caps-bootstrap",
      "credentials": [{"accessKey": "$SEAWEEDFS_BOOTSTRAP_ACCESS_KEY", "secretKey": "$SEAWEEDFS_BOOTSTRAP_SECRET_KEY"}],
      "actions": ["Admin:caps-expert-evidence", "Admin:caps-expert-identity", "Admin:caps-review-attachments", "Admin:caps-knowledge"]
    }
  ]
}
EOF
chmod 600 "$tmp"
if [ "${2:-}" = "--check" ]; then
    if ! cmp -s "$tmp" "$output"; then
        echo "Storage config differs from isolated credentials/policy; follow the rotation runbook." >&2
        exit 1
    fi
    echo "Storage credentials and policy match (credentials omitted)."
    exit 0
fi
mv -f -- "$tmp" "$output"
echo "Wrote isolated storage configuration (credentials omitted)."
