import uuid
from typing import Any

from qdrant_client.models import (
    FieldCondition,
    Filter,
    FilterSelector,
    MatchValue,
    PointStruct,
)

from app.config import settings
from app.core.models import embedding_model
from app.core.qdrant import qdrant_client, to_rfc3339
from app.schemas.statuses import DocumentStatus

UPSERT_BATCH_SIZE = settings.INGESTION_BATCH_SIZE


def _build_legal_filter(
    knowledge_document_id: str,
    *,
    article: str | None = None,
    clause: str | None = None,
    point: str | None = None,
    exclude_version: str | None = None,
) -> Filter:
    must: list[FieldCondition] = [
        FieldCondition(
            key="knowledge_document_id",
            match=MatchValue(value=knowledge_document_id),
        )
    ]
    if article:
        must.append(FieldCondition(key="article", match=MatchValue(value=article)))
    if clause:
        must.append(FieldCondition(key="clause", match=MatchValue(value=clause)))
    if point:
        must.append(FieldCondition(key="point", match=MatchValue(value=point)))

    must_not: list[FieldCondition] = []
    if exclude_version:
        must_not.append(
            FieldCondition(
                key="ingestion_version",
                match=MatchValue(value=exclude_version),
            )
        )

    return Filter(must=must, must_not=must_not or None)


class LegalIndexer:
    """Handles Qdrant vector indexing, safe zero-downtime replacement, partial repeal updates, and clause expansion."""

    @staticmethod
    def delete_by_document_id(knowledge_document_id: str) -> int:
        """Delete all vector points belonging to a knowledge document and return deleted count."""
        doc_filter = _build_legal_filter(knowledge_document_id)
        existing = qdrant_client.count(
            collection_name=settings.QDRANT_COLLECTION,
            count_filter=doc_filter,
            exact=True,
        ).count
        if existing > 0:
            qdrant_client.delete(
                collection_name=settings.QDRANT_COLLECTION,
                points_selector=FilterSelector(filter=doc_filter),
                wait=True,
            )
        return existing

    @staticmethod
    def update_document_metadata(
        knowledge_document_id: str,
        updates: dict[str, Any],
        *,
        article: str | None = None,
        clause: str | None = None,
        point: str | None = None,
    ) -> int:
        """
        Cập nhật hiệu lực hoặc trạng thái cho toàn văn bản HOẶC riêng từng Điều/Khoản/Điểm
        (hỗ trợ xử lý 'hết hiệu lực một phần' trong luật Việt Nam).
        """
        payload: dict[str, Any] = {}
        if "effective_from" in updates:
            if not updates["effective_from"]:
                raise ValueError("effective_from cannot be null or empty.")
            payload["effective_from"] = to_rfc3339(
                updates["effective_from"], is_end=False
            )
        if "effective_to" in updates:
            payload["effective_to"] = (
                to_rfc3339(updates["effective_to"], is_end=True)
                if updates["effective_to"]
                else None
            )
        if "status" in updates:
            status_val = updates["status"]
            if status_val is None:
                raise ValueError("status cannot be null.")
            payload["status"] = (
                status_val.value
                if isinstance(status_val, DocumentStatus)
                else status_val
            )
        if "amends" in updates:
            payload["amends"] = updates["amends"]

        if not payload:
            raise ValueError("At least one metadata field must be provided.")

        target_filter = _build_legal_filter(
            knowledge_document_id,
            article=article,
            clause=clause,
            point=point,
        )
        matched = qdrant_client.count(
            collection_name=settings.QDRANT_COLLECTION,
            count_filter=target_filter,
            exact=True,
        ).count
        if matched == 0:
            return 0

        qdrant_client.set_payload(
            collection_name=settings.QDRANT_COLLECTION,
            payload=payload,
            points=FilterSelector(filter=target_filter),
            wait=True,
        )
        return matched

    @staticmethod
    def list_documents() -> list[dict[str, Any]]:
        """Group every point in the collection by knowledge_document_id, with its chunk count."""
        docs: dict[str, dict[str, Any]] = {}
        offset = None
        while True:
            points, offset = qdrant_client.scroll(
                collection_name=settings.QDRANT_COLLECTION,
                limit=1000,
                offset=offset,
                with_payload=["knowledge_document_id", "document_number", "document_title"],
                with_vectors=False,
            )
            for p in points:
                payload = p.payload or {}
                doc_id = str(payload.get("knowledge_document_id") or "")
                doc = docs.setdefault(
                    doc_id,
                    {
                        "knowledge_document_id": doc_id,
                        "document_number": payload.get("document_number"),
                        "document_title": payload.get("document_title"),
                        "chunk_count": 0,
                    },
                )
                doc["chunk_count"] += 1
            if offset is None:
                return list(docs.values())

    @staticmethod
    def list_document_chunks(knowledge_document_id: str) -> list[dict[str, Any]]:
        """Every chunk payload of one document, in chunk order, without vectors."""
        fields = ["chunk_index", "article", "clause", "point", "text_content", "effective_from", "effective_to", "status"]
        chunks: list[dict[str, Any]] = []
        offset = None
        while True:
            points, offset = qdrant_client.scroll(
                collection_name=settings.QDRANT_COLLECTION,
                scroll_filter=_build_legal_filter(knowledge_document_id),
                limit=1000,
                offset=offset,
                with_payload=fields,
                with_vectors=False,
            )
            chunks.extend(p.payload or {} for p in points)
            if offset is None:
                return sorted(chunks, key=lambda c: c.get("chunk_index") or 0)

    @staticmethod
    def fetch_clause_siblings(
        clause_group_id: str, limit: int = 32
    ) -> list[dict[str, Any]]:
        """
        Helper cho Small-to-Big Retrieval: khi search trúng 1 điểm lẻ (hoặc Phần 2/3 của 1 khoản),
        gọi hàm này để kéo trọn các chunk cùng Khoản theo đúng thứ tự chunk_index.
        """
        points, _ = qdrant_client.scroll(
            collection_name=settings.QDRANT_COLLECTION,
            scroll_filter=Filter(
                must=[
                    FieldCondition(
                        key="clause_group_id",
                        match=MatchValue(value=clause_group_id),
                    )
                ]
            ),
            limit=limit,
            with_payload=True,
            with_vectors=False,
        )
        payloads = [p.payload for p in points if p.payload]
        payloads.sort(key=lambda x: (x.get("chunk_index", 0), x.get("part_index", 0)))
        return payloads

    @staticmethod
    def index_to_qdrant(chunks: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """
        Embed bằng embed_text (gọn, chống loãng vector), upsert theo batch với ingestion_version mới,
        sau đó mới xóa bản cũ để đảm bảo không bao giờ bị mất dữ liệu nếu upsert lỗi giữa chừng.
        """
        if not chunks:
            return []

        embed_texts = [c.get("embed_text") or c["text"] for c in chunks]
        vectors = embedding_model.embed_documents(embed_texts)

        ingestion_version = str(uuid.uuid4())
        points: list[PointStruct] = []
        kb_chunks_for_net: list[dict[str, Any]] = []

        for idx, (c, vec) in enumerate(zip(chunks, vectors)):
            point_id = str(uuid.uuid4())
            eff_from_rfc = to_rfc3339(c["effective_from"], is_end=False)
            eff_to_rfc = (
                to_rfc3339(c.get("effective_to"), is_end=True)
                if c.get("effective_to")
                else None
            )

            payload = {
                "knowledge_document_id": c["doc_id"],
                "legal_source_id": c["source_id"],
                "document_number": c["doc_number"],
                "document_title": c.get("doc_title") or "",
                "document_type": c.get("document_type"),
                "legal_rank": c.get("legal_rank"),
                "chapter": c.get("chapter"),
                "section": c.get("section"),
                "article": c["article"],
                "clause": c["clause"],
                "point": c["point"],
                "contained_points": c.get("contained_points") or [],
                "clause_group_id": c.get("clause_group_id"),
                "chunk_index": idx,
                "part_index": c.get("part_index", 1),
                "total_parts": c.get("total_parts", 1),
                "amends": c.get("amends"),
                "effective_from": eff_from_rfc,
                "effective_to": eff_to_rfc,
                "text_content": c["text"],
                "status": DocumentStatus.APPROVED,
                "ingestion_version": ingestion_version,
            }

            points.append(PointStruct(id=point_id, vector=vec, payload=payload))
            kb_chunks_for_net.append(
                {
                    "chunk_index": idx,
                    "qdrant_point_id": point_id,
                    "article": c["article"],
                    "clause": c["clause"],
                    "point": c["point"],
                    "effective_from": c["effective_from"],
                    "effective_to": c.get("effective_to"),
                    "metadata": payload,
                }
            )

        # 1. Upsert bản mới theo batch trước (an toàn với Bộ luật hàng nghìn chunk)
        try:
            for start in range(0, len(points), UPSERT_BATCH_SIZE):
                qdrant_client.upsert(
                    collection_name=settings.QDRANT_COLLECTION,
                    points=points[start : start + UPSERT_BATCH_SIZE],
                    wait=True,
                )
        except Exception:
            # Rollback các điểm vừa ghi dở của ingestion_version này, giữ nguyên dữ liệu cũ
            qdrant_client.delete(
                collection_name=settings.QDRANT_COLLECTION,
                points_selector=FilterSelector(
                    filter=Filter(
                        must=[
                            FieldCondition(
                                key="ingestion_version",
                                match=MatchValue(value=ingestion_version),
                            )
                        ]
                    )
                ),
                wait=True,
            )
            raise

        # 2. Chỉ xóa dữ liệu cũ của cùng doc_id sau khi bản mới đã ghi hoàn tất
        for doc_id in dict.fromkeys(c["doc_id"] for c in chunks if c.get("doc_id")):
            stale_filter = _build_legal_filter(
                doc_id, exclude_version=ingestion_version
            )
            qdrant_client.delete(
                collection_name=settings.QDRANT_COLLECTION,
                points_selector=FilterSelector(filter=stale_filter),
                wait=True,
            )

        return kb_chunks_for_net
