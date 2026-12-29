"""Grounding and coverage checks for the shared multi-part chat pipeline."""
import os
import time
from types import SimpleNamespace
from unittest.mock import Mock, patch

import pytest

from app.api.chat_routes import _chat_query
from app.modules.rag.generation.part_answers import BatchReply, PartReply
from app.modules.rag.query.tax_intent import query_intent
from app.modules.rag.retrieval.part_evidence import retrieve_parts
from app.modules.rag.retrieval.retriever import TemporalRetriever
from app.schemas.ai_results import QueryIntent, ScopeAnalysis
from app.schemas.chat_dto import ChatQueryRequest

QUESTION = "Khoản lỗ là gì và thời hạn chuyển lỗ là bao lâu?"
INTENT = QueryIntent(tasks=["definition", "lookup"],
                     fragments=["Khoản lỗ là gì", "thời hạn chuyển lỗ là bao lâu"],
                     goal="rule", missing="none", tax_item="none", treatment="none", employee=False)


def hit(i, text):
    return SimpleNamespace(id=i, score=0.9, payload={
        "legal_source_id": f"test-{i}", "document_number": "TEST", "article": f"Điều {i}",
        "text_content": text,
    })


A = hit(1, "Khoản lỗ là phần chênh lệch âm được xác định trong kỳ.")
B = hit(2, "Thời hạn chuyển lỗ được tính liên tục từ năm tiếp theo.")
FIRST = PartReply(part=1, conclusion=A.payload["text_content"] + " [1]", quote="phần chênh lệch âm")
SECOND = PartReply(part=2, conclusion=B.payload["text_content"] + " [2]", quote="được tính liên tục")


def retrieve(pools, intent=INTENT, deadline=None):
    retriever = Mock()
    retriever.retrieve_for_part.side_effect = pools
    with query_intent(QUESTION, intent):
        result = retrieve_parts(retriever, QUESTION, intent, "2026-01-01", "2026-12-31", None,
                                deadline or time.monotonic() + 60)
    return result, retriever


def test_rank_interleaving_deduplicates_and_preserves_shared_sources():
    (hits, parts), retriever = retrieve([[A, hit(3, "Shared")], [B, hit(3, "Shared")]])
    assert [h.id for h in hits] == [1, 2, 3]
    assert [p.sources for p in parts] == [(1, 3), (2, 3)]
    for call, fragment in zip(retriever.retrieve_for_part.call_args_list, INTENT.fragments):
        assert fragment in call.args[0]
        assert call.args[1:] == ("2026-01-01", "2026-12-31")


def test_unknown_fragments_are_not_search_evidence_and_deadline_is_enforced():
    intent = INTENT.model_copy(update={"fragments": ("invented 90%", "unknown")})
    (_, _), retriever = retrieve([[A], [B]], intent)
    assert "90%" not in str(retriever.retrieve_for_part.call_args_list)
    with pytest.raises(TimeoutError):
        retrieve([], deadline=time.monotonic() - 1)


def run_chat(pools, *batches):
    scope = ScopeAnalysis(is_cit=True, period_start="2026-01-01", period_end="2026-12-31",
                          needs_clarification=False, intent=INTENT)
    with (
        patch("app.api.routes.ScopeRouter.analyze", return_value=scope),
        patch.object(TemporalRetriever, "retrieve_for_part", side_effect=pools),
        patch("app.modules.rag.generation.part_answers.invoke_ollama_structured",
              side_effect=[BatchReply(answers=rows) for rows in batches]) as model,
    ):
        result = _chat_query(ChatQueryRequest(question=QUESTION))
    return result, model


def test_one_generation_orders_parts_and_keeps_citation_map():
    result, model = run_chat([[A], [B]], [SECOND, FIRST])
    model.assert_called_once()
    assert result.answer_status == "ANSWERED"
    assert result.answer.index(FIRST.conclusion) < result.answer.index(SECOND.conclusion)
    assert [c.legal_source_id for c in result.citations] == ["test-1", "test-2"]


@pytest.mark.parametrize("bad", [
    FIRST.model_copy(update={"conclusion": "Khoản lỗ là gì? [1]"}),
    FIRST.model_copy(update={"conclusion": "Khoản lỗ là 997 triệu đồng [1]."}),
    FIRST.model_copy(update={"quote": "không hề có trong nguồn"}),
    FIRST.model_copy(update={"conclusion": "Thông tin từ nguồn khác [2]", "quote": SECOND.quote}),
    FIRST.model_copy(update={"conclusion": "Thiếu nguồn"}),
])
def test_unverified_part_does_not_erase_the_other_answer(bad):
    result, model = run_chat([[A], [B]], [bad, SECOND], [bad])
    assert model.call_count == 2 and result.answer_status == "ANSWERED"
    assert "Chưa xác minh" in result.answer and "liên tục từ năm tiếp theo. [1]" in result.answer
    assert len(result.citations) == 1 and result.citations[0].legal_source_id == "test-2"
    assert "997" not in result.answer


def test_retry_only_missing_part():
    result, model = run_chat([[A], [B]], [FIRST], [SECOND])
    assert model.call_count == 2 and len(result.citations) == 2
    retry = model.call_args_list[1].args[0][1]["content"]
    assert '"part": 2' in retry and '"part": 1' not in retry


def test_no_hits_do_not_trigger_generation_or_invent_a_citation():
    result, model = run_chat([[], []])
    model.assert_not_called()
    assert result.answer_status == "REJECTED" and not result.citations


def test_missing_pool_is_explicit_and_keeps_supported_result():
    result, model = run_chat([[A], []], [FIRST])
    model.assert_called_once()
    assert result.answer_status == "ANSWERED" and len(result.citations) == 1
    assert "Chưa đủ căn cứ" in result.answer


def test_generic_actor_does_not_displace_shared_subject():
    q = "Chuyển lỗ là gì và doanh nghiệp phải đáp ứng điều kiện nào?"
    intent = INTENT.model_copy(update={"tasks": ("definition", "eligibility"),
                                       "subjects": ("Chuyển lỗ", "doanh nghiệp"),
                                       "fragments": ("Chuyển lỗ là gì", "điều kiện nào")})
    incidental = hit(1, "Điều A. Ưu đãi doanh nghiệp\\nNội dung: Doanh nghiệp phải đáp ứng điều kiện chuyển lỗ.")
    direct = hit(2, "Điều B. Chuyển lỗ\\nNội dung: Điều kiện được chuyển lỗ.")
    retriever = Mock()
    retriever.retrieve_for_part.return_value = [incidental, direct]
    with query_intent(q, intent):
        hits, parts = retrieve_parts(retriever, q, intent, "2026-01-01", "2026-12-31", None,
                                     time.monotonic() + 10)
    assert hits == [direct] and all(part.sources == (1,) for part in parts)


def test_retry_timeout_keeps_verified_part():
    scope = ScopeAnalysis(is_cit=True, period_start="2026-01-01", period_end="2026-12-31",
                          needs_clarification=False, intent=INTENT)
    with (
        patch("app.api.routes.ScopeRouter.analyze", return_value=scope),
        patch.object(TemporalRetriever, "retrieve_for_part", side_effect=[[A], [B]]),
        patch("app.modules.rag.generation.part_answers.invoke_ollama_structured",
              side_effect=[BatchReply(answers=[FIRST]), TimeoutError()]),
    ):
        result = _chat_query(ChatQueryRequest(question=QUESTION))
    assert result.answer_status == "ANSWERED" and FIRST.conclusion in result.answer
    assert "Chưa xác minh" in result.answer and len(result.citations) == 1


def test_single_question_echo_cannot_become_a_source_quote():
    from app.modules.rag.generation.generator import GroundedGenerator
    q = "Khoản lỗ là gì?"
    intent = INTENT.model_copy(update={"tasks": ("definition",)})
    reply = SimpleNamespace(content='{"answerable":true,"used_sources":[1],"conclusion":"Khoản lỗ là gì? [1]"}')
    with (
        query_intent(q, intent),
        patch("app.modules.rag.generation.generator.invoke_chat_ollama", return_value=reply),
        patch("app.modules.rag.generation.generator._quote_top_source") as fallback,
    ):
        result = GroundedGenerator.generate_answer(q, [A], "2026")
    fallback.assert_not_called()
    assert result["answer_status"] == "REJECTED" and not result["citations"]


@pytest.mark.skipif(os.getenv("RUN_MULTIPART_RAG_EVAL") != "1", reason="requires a populated local Qdrant and Ollama")
def test_live_multipart_definition_and_conditions():
    result = _chat_query(ChatQueryRequest(
        question="Chuyển lỗ là gì và doanh nghiệp cần đáp ứng điều kiện nào khi tính TNDN?",
        user_tax_period="2026",
    ))
    assert result.answer_status == "ANSWERED" and result.citations
    body = result.answer.split("Kết luận:")[-1]
    assert "Giải thích thuật ngữ" in body and "Điều kiện áp dụng" in body
    assert "Chưa đủ căn cứ" not in body and "Chưa xác minh" not in body


def test_distinct_subjects_cannot_borrow_a_sibling_source():
    q = "Khấu hao là gì và chuyển lỗ là gì?"
    intent = INTENT.model_copy(update={
        "tasks": ("definition", "definition"),
        "subjects": ("Khấu hao", "chuyển lỗ"),
        "fragments": ("Khấu hao là gì", "chuyển lỗ là gì"),
    })
    retriever = Mock()
    retriever.retrieve_for_part.return_value = [hit(1, "Khấu hao là phân bổ giá trị tài sản.")]
    with query_intent(q, intent):
        _, parts = retrieve_parts(retriever, q, intent, "2026-01-01", "2026-12-31", None, time.monotonic()+5)
    assert parts[0].sources == (1,) and parts[1].sources == ()
    assert parts[1].subject == "chuyển lỗ"
