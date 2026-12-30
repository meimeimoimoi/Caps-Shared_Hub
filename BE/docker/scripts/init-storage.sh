#!/bin/sh
# Provision only the four application buckets with a separate bootstrap identity.
set -eu
for bucket in caps-expert-evidence caps-expert-identity caps-review-attachments caps-knowledge; do
    attempt=0
    until aws --endpoint-url http://seaweedfs:8333 s3api head-bucket --bucket "$bucket" >/dev/null 2>&1; do
        if aws --endpoint-url http://seaweedfs:8333 s3api create-bucket --bucket "$bucket" >/dev/null 2>&1; then
            break
        fi
        attempt=$((attempt + 1))
        if [ "$attempt" -ge 30 ]; then
            echo "Storage provisioning failed: check availability and bootstrap permissions." >&2
            exit 1
        fi
        sleep 2
    done
done
echo "Application buckets are ready."
