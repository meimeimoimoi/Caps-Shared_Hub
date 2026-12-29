from typing import Any

from app.core.qdrant import to_rfc3339
from app.modules.ingestion.doc_metadata import (
    _AMEND_TARGET_RE,
    _CLAUSE_NUM_PATTERN,
    _LEADING_CLAUSE_RE,
    _LEADING_POINT_RE,
    _LINE_CLAUSE_START_RE,
    _PATH_CLAUSE_RE,
    _PATH_POINT_RE,
    _POINT_NUM_PATTERN,
    _SUBPOINT_SPLIT_RE,
    _VALID_PART_RE,
    _amended_target,
    _extract_unit_point,
    _format_prefix,
    resolve_document_metadata,
    _sanitize_part_header,
    infer_missing_clause_and_point,
)
from app.modules.ingestion.text_splitter import (
    CHUNK_OVERLAP_CHARS,
    MAX_CHUNK_CHARS,
    MAX_CLAUSE_CHARS,
    MAX_SHARED_LEAD_CHARS,
    MAX_SHARED_TAIL_CHARS,
    MIN_BODY_CHARS,
    _MD_TABLE_SEP_RE,
    _build_clause_chunks,
    _compact_lead_text,
    _expand_inline_subpoints,
    _legacy_clauses_to_units,
    _normalize_article_units,
    _numbered_unit_text,
    _split_appendix_body,
    _split_body,
    _split_top_level_clauses,
)
from app.schemas.errors import ErrorChunkEmpty
from app.schemas.ingestion_dto import IngestDocRequest


class ChunkValidationError(ValueError):
    """Raised when an ingestion request has empty chunks or invalid effective dates."""


class LegalChunker:
    @staticmethod
    def prepare_ingest_chunks(req: IngestDocRequest) -> list[dict[str, Any]]:
        """Build normalized chunks from pre-split items or content_json and validate effective dates."""
        chunks_to_index: list[dict[str, Any]] = []
        doc_type, legal_rank = resolve_document_metadata(
            req.document_number, req.title or "", req.doc_type
        )

        if req.chunks and len(req.chunks) > 0:
            default_eff_from = req.effective_from or req.vbhn_effective_from
            for c in req.chunks:
                art_label = _format_prefix("Điều", c.article)
                clause_label, point_label = infer_missing_clause_and_point(
                    c.clause, c.point, c.text, c.path
                )
                clause_group_id = f"{req.knowledge_document_id}::{art_label or ''}::{clause_label or ''}"
                chunks_to_index.append(
                    {
                        "doc_id": req.knowledge_document_id,
                        "source_id": req.legal_source_id,
                        "doc_number": req.document_number,
                        "doc_title": req.title,
                        "document_type": doc_type,
                        "legal_rank": legal_rank,
                        "chapter": getattr(c, "chapter", None),
                        "section": getattr(c, "section", None),
                        "article": art_label,
                        "clause": clause_label,
                        "point": point_label,
                        "contained_points": [point_label] if point_label else [],
                        "clause_group_id": clause_group_id,
                        "amends": c.amends,
                        "part_index": 1,
                        "total_parts": 1,
                        "effective_from": c.effective_from or default_eff_from,
                        "effective_to": c.effective_to or req.effective_to,
                        "text": c.text,
                        "embed_text": c.text,
                    }
                )
        else:
            if not req.content_json:
                raise ChunkValidationError(ErrorChunkEmpty.EMPTY_CHUNK)
            chunks_to_index = LegalChunker.chunk_document(req.model_dump())

        if not chunks_to_index:
            raise ChunkValidationError(ErrorChunkEmpty.EMPTY_CHUNK)

        for chunk in chunks_to_index:
            eff_from = chunk.get("effective_from")
            if not eff_from or not str(eff_from).strip():
                raise ChunkValidationError(
                    "effective_from is required for indexing legal chunks."
                )
            try:
                to_rfc3339(str(eff_from), is_end=False)
                if chunk.get("effective_to"):
                    to_rfc3339(str(chunk["effective_to"]), is_end=True)
            except ValueError as e:
                raise ChunkValidationError(
                    "Invalid effective date format (expected YYYY-MM-DD)."
                ) from e

        return chunks_to_index

    @staticmethod
    def chunk_document(data: dict[str, Any]) -> list[dict[str, Any]]:
        chunks: list[dict[str, Any]] = []
        doc_num = data["document_number"]
        doc_title = (data.get("title") or "").strip()
        doc_id = data["knowledge_document_id"]
        source_id = data["legal_source_id"]
        eff_from = data.get("effective_from") or data.get("vbhn_effective_from")
        eff_to = data.get("effective_to")
        content_json = data.get("content_json") or {}

        doc_type, legal_rank = resolve_document_metadata(
            doc_num, doc_title, data.get("doc_type") or data.get("document_type"),
        )

        doc_header = (
            f"Văn bản: {doc_num} - {doc_title}" if doc_title else f"Văn bản: {doc_num}"
        )
        short_doc_title = (
            (doc_title[:100] + "...") if len(doc_title) > 100 else doc_title
        )
        compact_doc_prefix = (
            f"{doc_num} ({short_doc_title})" if short_doc_title else doc_num
        )

        def append_chunk_parts(
            header: str,
            compact_header: str,
            body: str,
            *,
            chapter_label: str | None,
            section_label: str | None,
            article_label: str | None,
            clause_label: str | None,
            point_label: str | None,
            contained_points: list[str] | None = None,
            amends: str | None = None,
            is_appendix: bool = False,
        ) -> None:
            clean_body = (body or "").strip()
            if not clean_body:
                return

            limit = max(MAX_CHUNK_CHARS - len(header) - 20, MIN_BODY_CHARS)
            parts = (
                _split_appendix_body(clean_body, limit)
                if is_appendix
                else _split_body(clean_body, limit)
            )
            total_parts = len(parts)
            clause_group_id = f"{doc_id}::{article_label or ''}::{clause_label or ''}"

            for idx, part in enumerate(parts, start=1):
                part_suffix = f" [Phần {idx}/{total_parts}]" if total_parts > 1 else ""
                full_text = f"{header}{part_suffix}\nNội dung: {part}".strip()
                embed_text = f"{compact_header}{part_suffix}\n{part}".strip()

                chunks.append(
                    {
                        "doc_id": doc_id,
                        "source_id": source_id,
                        "doc_number": doc_num,
                        "doc_title": doc_title,
                        "document_type": doc_type,
                        "legal_rank": legal_rank,
                        "chapter": chapter_label,
                        "section": section_label,
                        "article": article_label,
                        "clause": clause_label,
                        "point": point_label,
                        "contained_points": contained_points
                        or ([point_label] if point_label else []),
                        "clause_group_id": clause_group_id,
                        "amends": amends,
                        "part_index": idx,
                        "total_parts": total_parts,
                        "effective_from": eff_from,
                        "effective_to": eff_to,
                        "text": full_text,
                        "embed_text": embed_text,
                    }
                )

        def process_article(
            art: dict[str, Any],
            part_header: str | None = None,
            ch_header: str | None = None,
            sec_header: str | None = None,
        ) -> None:
            art_num = str(art.get("number") or "").strip()
            art_name = str(art.get("title") or "").strip()
            art_label = (
                _format_prefix("Điều", art_num)
                or _format_prefix("Điều", art_name)
                or None
            )
            art_heading = (
                f"{art_label}. {art_name}"
                if art_label
                and art_name
                and not art_label.lower().endswith(art_name.lower())
                else (art_label or art_name)
            )

            amends_target = art.get("amends") or _amended_target(art_name)
            display_art_label = (
                f"{art_label} ({amends_target})"
                if art_label and amends_target and f"({amends_target})" not in art_label
                else art_label
            )

            art_sec = sec_header or _format_prefix("Mục", art.get("section"))
            art_subsec = _format_prefix("Tiểu mục", art.get("subsection"))
            full_sec = " -> ".join(p for p in (art_sec, art_subsec) if p) or None

            units = art.get("units")
            if units is None and art.get("clauses"):
                units = _legacy_clauses_to_units(art.get("clauses") or [])

            if units:
                clause_chunks = _build_clause_chunks(units)
            else:
                raw_content = str(art.get("content") or art_name or "").strip()
                clause_chunks = (
                    [
                        {
                            "clause": None,
                            "point": None,
                            "contained_points": [],
                            "body": raw_content,
                        }
                    ]
                    if raw_content
                    else []
                )

            for item in clause_chunks:
                clause_label = _format_prefix("Khoản", item["clause"])
                point_label = _format_prefix("Điểm", item["point"])
                contained_pts = [
                    p
                    for p in (
                        _format_prefix("Điểm", x) for x in item["contained_points"]
                    )
                    if p
                ]

                crumbs = [
                    p
                    for p in (
                        part_header,
                        ch_header,
                        full_sec,
                        art_heading,
                        clause_label,
                        point_label,
                    )
                    if p
                ]
                header = (
                    f"{doc_header}\n" + " -> ".join(crumbs) if crumbs else doc_header
                )

                compact_crumbs = [
                    p
                    for p in (
                        compact_doc_prefix,
                        full_sec,
                        art_heading,
                        clause_label,
                        point_label,
                    )
                    if p
                ]
                compact_header = " | ".join(compact_crumbs)

                append_chunk_parts(
                    header,
                    compact_header,
                    item["body"],
                    chapter_label=ch_header,
                    section_label=full_sec,
                    article_label=display_art_label,
                    clause_label=clause_label,
                    point_label=point_label,
                    contained_points=contained_pts,
                    amends=amends_target,
                )

        def append_appendices() -> None:
            for appendix in content_json.get("appendices") or []:
                title = str(appendix.get("title") or "").strip() or "Phụ lục"
                append_chunk_parts(
                    f"{doc_header}\n{title}",
                    f"{compact_doc_prefix} | {title}",
                    str(appendix.get("text") or ""),
                    chapter_label=None,
                    section_label=None,
                    article_label=title,
                    clause_label=None,
                    point_label=None,
                    is_appendix=True,
                )

        chapters = content_json.get("chapters") or []
        if chapters:
            for chapter in chapters:
                part_header = _sanitize_part_header(chapter.get("part"))

                ch_num = chapter.get("number")
                ch_title = (chapter.get("title") or "").strip()
                ch_header = (
                    f"{_format_prefix('Chương', str(ch_num))}. {ch_title}".strip(". ")
                    if ch_num
                    else (ch_title if ch_title and len(ch_title) <= 120 else None)
                )

                sections = chapter.get("sections") or []
                if sections:
                    for sec in sections:
                        sec_num = sec.get("number")
                        sec_title = (sec.get("title") or "").strip()
                        sec_header = (
                            f"{_format_prefix('Mục', str(sec_num))}. {sec_title}".strip(
                                ". "
                            )
                            if sec_num
                            else (sec_title or None)
                        )
                        for art in sec.get("articles") or []:
                            process_article(
                                art,
                                part_header=part_header,
                                ch_header=ch_header,
                                sec_header=sec_header,
                            )

                for art in chapter.get("articles") or []:
                    process_article(art, part_header=part_header, ch_header=ch_header)

            append_appendices()
            return chunks

        for art in content_json.get("articles") or []:
            process_article(art)

        append_appendices()
        return chunks


__all__ = [
    "CHUNK_OVERLAP_CHARS",
    "ChunkValidationError",
    "LegalChunker",
    "MAX_CHUNK_CHARS",
    "MAX_CLAUSE_CHARS",
    "MAX_SHARED_LEAD_CHARS",
    "MAX_SHARED_TAIL_CHARS",
    "MIN_BODY_CHARS",
    "infer_missing_clause_and_point",
]
