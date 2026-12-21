"""Check a synthetic crawler export through Ingestion, PostgreSQL and in-memory indexing."""

from contextlib import contextmanager
from copy import deepcopy
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import time
from unittest.mock import MagicMock, patch
from urllib.parse import urlparse

from run_fix06_chat import BE, app, serve, settings

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from test_kb_approve_e2e import APPROVE_REQUEST, VECTOR, QdrantClient, TemporalRetriever, init_qdrant


@contextmanager
def postgres():
    name = "fix06-" + secrets.token_hex(6)
    password = secrets.token_hex(24)
    container = subprocess.check_output([
        "docker", "run", "--pull=never", "-d", "--rm", "--name", name,
        "-e", f"POSTGRES_DB={name}", "-e", "POSTGRES_PASSWORD", "-p", "127.0.0.1::5432",
        "--tmpfs", "/var/lib/postgresql/data", "postgres:17"
    ], env=dict(os.environ, POSTGRES_PASSWORD=password), text=True).strip()
    if not re.fullmatch("[0-9a-f]{64}", container):
        raise RuntimeError("Invalid local container id")
    try:
        for _ in range(60):
            ready = subprocess.run([
                "docker", "exec", container, "pg_isready", "-q", "-h", "127.0.0.1",
                "-U", "postgres", "-d", name,
            ])
            if ready.returncode == 0:
                break
            time.sleep(0.25)
        else:
            raise TimeoutError("Disposable PostgreSQL did not start")
        address = subprocess.check_output(["docker", "port", container, "5432/tcp"], text=True).strip()
        if not re.fullmatch(r"127\.0\.0\.1:[0-9]+", address):
            raise RuntimeError("Only a loopback PostgreSQL host is supported")
        yield name, password, address.split(":")[1]
    finally:
        subprocess.run(["docker", "stop", container], check=True, stdout=subprocess.DEVNULL)


def export():
    content = deepcopy(APPROVE_REQUEST["content_json"])
    for chapter in content["chapters"]:
        for article in chapter["articles"]:
            for unit in article["units"]:
                unit.pop("reviewed", None)
    return json.dumps({
        "schema_version": 2,
        "legal_source": {
            "document_number": "FIX06/2025/TEST", "doc_type": APPROVE_REQUEST["doc_type"],
            "title": "Tài liệu giả lập kiểm thử FIX06",
        },
        "knowledge_document": {
            "source": "CRAWL_VBPL", "effective_from": APPROVE_REQUEST["effective_from"],
            "content_json": content,
            "file_hash": hashlib.sha256(json.dumps(content).encode()).hexdigest(),
        },
    })


def main():
    qdrant = QdrantClient(":memory:")
    embedder = MagicMock()
    embedder.embed_documents.side_effect = lambda texts: [VECTOR for _ in texts]
    embedder.embed_query.return_value = VECTOR
    key = secrets.token_hex(24)
    with (
        postgres() as db,
        patch.object(settings, "INTERNAL_API_KEY", key),
        patch.object(settings, "RAG_RERANKER_ENABLED", False),
        patch("app.core.qdrant.qdrant_client", qdrant),
        patch("app.modules.ingestion.indexer.qdrant_client", qdrant),
        patch("app.modules.rag.retrieval.retriever.qdrant_client", qdrant),
        patch("app.modules.ingestion.indexer.embedding_model", embedder),
        patch("app.modules.rag.retrieval.retriever.embedding_model", embedder),
        serve(app) as ai,
    ):
        init_qdrant()
        subprocess.run([
            "dotnet", "test", "tests/Caps.Ingestion.UnitTests", "--no-build", "--filter",
            "FullyQualifiedName~Synthetic_export_is_reviewed_indexed_and_not_duplicated", "-v:minimal",
        ], cwd=BE, env=dict(
            os.environ, FIX06_CRAWL_LOOPBACK="1", FIX06_CRAWL_DATABASE=db[0],
            FIX06_CRAWL_PASSWORD=db[1], FIX06_CRAWL_PORT=db[2],
            FIX06_CRAWL_AI_PORT=str(urlparse(ai).port), FIX06_CRAWL_KEY=key, FIX06_CRAWL_EXPORT=export(),
        ), check=True, timeout=100)
        assert qdrant.count(settings.QDRANT_COLLECTION, exact=True).count == 4
        assert not TemporalRetriever.retrieve("thuế suất", "2024-01-01", "2024-12-31", limit=50)
        hits = TemporalRetriever.retrieve("thuế suất", "2026-01-01", "2026-12-31", limit=50)
        assert len(hits) == 4
        assert all(h.payload["status"] == "APPROVED" for h in hits)
        assert all(h.payload["document_number"] == "FIX06/2025/TEST" for h in hits)
        assert any("Thuế suất phổ thông" in h.payload["text_content"] for h in hits)
        print("PASS pending import, duplicate guard, review, approval, four chunks and period-aware retrieval")


if __name__ == "__main__":
    main()
