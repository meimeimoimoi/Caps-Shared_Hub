"""Unit and regression tests for BE/ai-service latency optimizations (R1-R4)."""

from concurrent.futures import ThreadPoolExecutor
from datetime import date
import gc
from pathlib import Path
import sys
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import patch

AI_SERVICE_ROOT = Path(__file__).resolve().parents[2]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.config import settings  # noqa: E402
from app.core.models import scope_llm_model  # noqa: E402
from app.modules.rag.generation.prompts import build_grounded_answer_prompt  # noqa: E402
from app.modules.rag.guardrails.numbers import find_ungrounded_numbers  # noqa: E402
from app.modules.rag.query import router as router_module  # noqa: E402
from app.modules.rag.query.router import ScopeRouter  # noqa: E402
from app.modules.rag.retrieval import retriever as retriever_module  # noqa: E402
from app.modules.rag.retrieval.context_budget import select_prompt_chunks  # noqa: E402
from app.modules.rag.retrieval.reranker import (  # noqa: E402
    _RERANKER_BATCH_SIZE,
    _RERANKER_MAX_LENGTH,
    _RERANK_SHORTLIST_SIZE,
    _rerank_hits,
    _reranker_cpu_threads,
    set_rerank_score,
)
from app.modules.rag.retrieval.retriever import (  # noqa: E402
    TemporalRetriever,
    _clear_embed_cache,
)


def _make_hit(
    hit_id: int,
    text: str,
    *,
    doc: str = "67/2025/QH15",
    article: str = "Điều 9",
    clause: str | None = "Khoản 1",
    point: str | None = None,
    score: float = 0.65,
    clause_group_id: str | None = None,
    total_parts: int = 1,
    part_index: int = 1,
):
    return SimpleNamespace(
        id=hit_id,
        score=score,
        payload={
            "document_number": doc,
            "document_title": "Luật Thuế thu nhập doanh nghiệp",
            "article": article,
            "clause": clause,
            "point": point,
            "effective_from": "2025-10-01T00:00:00Z",
            "effective_to": None,
            "clause_group_id": clause_group_id,
            "total_parts": total_parts,
            "part_index": part_index,
            "text_content": text,
        },
    )


class _DummyEmbeddingModel:
    """Weakrefable fake embedding model tracking embed_query invocations."""

    def __init__(self, vector: list[float]):
        self.vector = vector
        self.calls: list[str] = []
        self._lock = threading.Lock()

    def embed_query(self, text: str) -> list[float]:
        with self._lock:
            self.calls.append(text)
        return list(self.vector)


class ScopeRouterFastPathTests(unittest.TestCase):
    """R1: ScopeRouter deterministic fast-path, guardrails, and scope_llm_model routing."""

    def test_fast_path_setting_default_and_scope_llm_model_budget(self):
        self.assertTrue(settings.SCOPE_ROUTER_FAST_PATH_ENABLED)
        self.assertEqual(scope_llm_model.bound.num_predict, settings.RAG_SCOPE_TOKENS)
        self.assertEqual(scope_llm_model.bound.num_ctx, settings.OLLAMA_NUM_CTX)
        self.assertEqual(scope_llm_model.bound.num_ctx, 6144)

    def test_fast_path_hits_resolve_period_without_calling_any_llm(self):
        cases = [
            (
                "Chi phí tiếp khách có được trừ khi tính thuế TNDN không?",
                "2025",
                None,
                (date(2025, 1, 1), date(2025, 12, 31)),
                False,
            ),
            (
                "Thuế suất thuế thu nhập doanh nghiệp phổ thông năm 2026 là bao nhiêu?",
                None,
                None,
                (date(2026, 1, 1), date(2026, 12, 31)),
                False,
            ),
            (
                "Chi phí khấu hao tài sản cố định có được trừ thuế TNDN không?",
                None,
                "2025",
                (date(2025, 1, 1), date(2025, 12, 31)),
                True,
            ),
            (
                "Chi phí tiếp khách có được trừ thuế TNDN?\nClarification: 2025",
                None,
                None,
                (date(2025, 1, 1), date(2025, 12, 31)),
                False,
            ),
            (
                "Tạm nộp thuế TNDN quý 1/2026 hạn cuối ngày nào?",
                "2026",
                None,
                (date(2026, 1, 1), date(2026, 12, 31)),
                False,
            ),
            (
                "Khoản chi này có được trừ khi tính CIT năm 2026 không?",
                None,
                None,
                (date(2026, 1, 1), date(2026, 12, 31)),
                False,
            ),
            (
                "Doanh thu 2 tỷ, lỗ năm 2024 chuyển sang 200 triệu: thuế TNDN phải nộp?",
                "2025",
                None,
                (date(2025, 1, 1), date(2025, 12, 31)),
                False,
            ),
            (
                "Theo Nghị định 320/2025/NĐ-CP chi phí quảng cáo TNDN năm 2026 có bị khống chế không?",
                None,
                None,
                (date(2026, 1, 1), date(2026, 12, 31)),
                False,
            ),
            (
                "Quy định chuyển lỗ thuế TNDN từ năm 2021 đến năm 2026 thay đổi ra sao?",
                None,
                None,
                (date(2021, 1, 1), date(2026, 12, 31)),
                False,
            ),
        ]

        for question, user_period, default_period, expected_span, expected_default in cases:
            with (
                self.subTest(question=question, user_period=user_period, default_period=default_period),
                patch("app.modules.rag.query.router.llm_model") as mock_llm,
                patch("app.modules.rag.query.router.scope_llm_model") as mock_scope_llm,
            ):
                result = ScopeRouter.analyze(question, user_period, default_period)
                mock_llm.invoke.assert_not_called()
                mock_scope_llm.invoke.assert_not_called()
                self.assertTrue(result.is_cit)
                self.assertFalse(result.needs_clarification)
                self.assertIsNone(result.clarification_msg)
                self.assertIsNone(result.canonical_query)
                self.assertEqual((result.period_start, result.period_end), expected_span)
                self.assertEqual(result.used_default_period, expected_default)

    def test_disabling_fast_path_forces_llm_call(self):
        llm_reply = SimpleNamespace(
            content='{"is_cit":true,"period_start":"2026-01-01","period_end":"2026-12-31","needs_clarification":false,"clarification_msg":null}'
        )
        with (
            patch.object(settings, "SCOPE_ROUTER_FAST_PATH_ENABLED", False),
            patch("app.modules.rag.query.router.llm_model") as mock_llm,
        ):
            mock_llm.invoke.return_value = llm_reply
            result = ScopeRouter.analyze(
                "Thuế suất thuế TNDN phổ thông năm 2026 là bao nhiêu?",
                "2026",
            )
        mock_llm.invoke.assert_called_once()
        self.assertTrue(result.is_cit)
        self.assertEqual(result.period_start, date(2026, 1, 1))

    def test_fast_path_misses_route_to_llm_fallback(self):
        llm_reply = SimpleNamespace(
            content='{"is_cit":true,"period_start":null,"period_end":null,"needs_clarification":true,"clarification_msg":"Vui lòng nêu rõ kỳ tính thuế."}'
        )
        miss_cases = [
            ("unaccented_vietnamese", "Thue suat TNDN nam 2026 la bao nhieu?", "2026", None),
            ("english_question", "What is the corporate income tax rate in 2026?", "2026", None),
            (
                "non_cit_keyword_with_cit",
                "Doanh nghiệp chi tiền hỗ trợ người phụ thuộc cho nhân viên có được trừ khi tính thuế TNDN năm 2025 không?",
                "2025",
                None,
            ),
            (
                "investment_project_context",
                "Chi phí khấu hao tài sản cố định của dự án đầu tư có được trừ khi tính thuế TNDN năm 2026 không?",
                "2026",
                None,
            ),
            (
                "hightech_zone_context",
                "Doanh nghiệp trong khu công nghệ cao có phải nộp hồ sơ quyết toán thuế TNDN năm 2026 không?",
                "2026",
                None,
            ),
            (
                "reduction_percentage",
                "Doanh nghiệp nhỏ và vừa có được giảm 30% thuế TNDN năm 2025 không?",
                "2025",
                None,
            ),
            (
                "incentive_intent_keyword",
                "Doanh nghiệp có được miễn thuế TNDN năm 2026 không?",
                "2026",
                None,
            ),
            (
                "attachment_reference",
                "Tài liệu đính kèm này có được trừ thuế TNDN năm 2026 không?",
                "2026",
                None,
            ),
            (
                "missing_period",
                "Chi phí tiếp khách có được trừ thuế TNDN không?",
                None,
                None,
            ),
            (
                "multi_year_ambiguity_no_user_period",
                "So sánh thuế suất TNDN năm 2024 và năm 2025?",
                None,
                None,
            ),
            (
                "multi_year_ambiguity_with_user_period",
                "So sánh thuế suất TNDN năm 2024 và năm 2025?",
                "2025",
                None,
            ),
            (
                "conflicting_periods",
                "Chi phí lãi vay TNDN năm 2019 có bị khống chế không?",
                "2025",
                None,
            ),
            (
                "word_boundary_prevents_citation_false_match",
                "Trích dẫn citation về chi phí doanh nghiệp năm 2026 có hợp lệ không?",
                "2026",
                None,
            ),
            (
                "multi_year_omitted_second_nam_keyword",
                "So sánh thuế TNDN năm 2024 và 2025?",
                None,
                None,
            ),
            (
                "multi_year_comma_separated_omitted_nam",
                "Thuế TNDN năm 2024, 2025 có khác nhau không?",
                None,
                None,
            ),
        ]

        for label, question, user_period, default_period in miss_cases:
            with (
                self.subTest(case=label),
                patch("app.modules.rag.query.router.llm_model") as mock_llm,
            ):
                mock_llm.invoke.return_value = llm_reply
                ScopeRouter.analyze(question, user_period, default_period)
                mock_llm.invoke.assert_called_once()

    def test_unmocked_llm_model_uses_scope_llm_model_and_mocked_uses_llm_model(self):
        reply = SimpleNamespace(
            content='{"is_cit":true,"period_start":null,"period_end":null,"needs_clarification":true,"clarification_msg":"Vui lòng cho biết kỳ thuế."}'
        )
        ambiguous_q = "Chi phí tiếp khách có được trừ thuế TNDN không?"

        # When router.llm_model is left at its original reference, runtime falls back to scope_llm_model.
        self.assertIs(router_module.llm_model, router_module._ORIG_LLM_MODEL)
        with patch("app.modules.rag.query.router.scope_llm_model") as mock_scope_llm:
            mock_scope_llm.invoke.return_value = reply
            res = ScopeRouter.analyze(ambiguous_q, None)
        mock_scope_llm.invoke.assert_called_once()
        self.assertTrue(res.needs_clarification)

        # When router.llm_model is patched in tests, the patched llm_model is used instead.
        with (
            patch("app.modules.rag.query.router.llm_model") as mock_llm,
            patch("app.modules.rag.query.router.scope_llm_model") as mock_scope_llm,
        ):
            mock_llm.invoke.return_value = reply
            ScopeRouter.analyze(ambiguous_q, None)
        mock_llm.invoke.assert_called_once()
        mock_scope_llm.invoke.assert_not_called()


class RetrievalAndRerankerOptimizationTests(unittest.TestCase):
    """R2: Embedding LRU cache, select_prompt_chunks cap/priority, and reranker tuning."""

    def setUp(self):
        _clear_embed_cache()

    def tearDown(self):
        _clear_embed_cache()

    def _run_search(self, model: object, query: str) -> list[float]:
        captured_vectors: list[list[float]] = []

        def _fake_query(query_vector, temporal_filter, candidate_limit, *, score_threshold=0.30):
            captured_vectors.append(list(query_vector))
            return [_make_hit(1, "Quy định chung.", score=0.7)]

        with (
            patch.object(retriever_module, "embedding_model", model),
            patch.object(TemporalRetriever, "_query", side_effect=_fake_query),
            patch(
                "app.modules.rag.retrieval.retriever._fetch_explicit_reference_hits",
                return_value=[],
            ),
        ):
            TemporalRetriever._search(query, "2026-01-01", "2026-12-31", 10)
        return captured_vectors[0]

    def test_embedding_cache_hits_and_keys_by_model_instance(self):
        model_a = _DummyEmbeddingModel([0.1, 0.2, 0.3])
        model_b = _DummyEmbeddingModel([0.9, 0.8, 0.7])

        vec_a1 = self._run_search(model_a, "thuế suất thuế TNDN")
        vec_a1.append(999.0)  # Mutating returned copy must not corrupt cached entry.
        vec_a2 = self._run_search(model_a, "thuế suất thuế TNDN")
        vec_b1 = self._run_search(model_b, "thuế suất thuế TNDN")

        self.assertEqual(model_a.calls, ["thuế suất thuế TNDN"])
        self.assertEqual(model_b.calls, ["thuế suất thuế TNDN"])
        self.assertEqual(vec_a2, [0.1, 0.2, 0.3])
        self.assertEqual(vec_b1, [0.9, 0.8, 0.7])

    def test_embedding_cache_prevents_stale_hit_after_gc_id_reuse(self):
        model_a = _DummyEmbeddingModel([1.0, 2.0])
        old_id = id(model_a)
        self.assertEqual(self._run_search(model_a, "chi phí được trừ"), [1.0, 2.0])
        del model_a
        gc.collect()

        # Allocate fresh instances (often reusing old_id in CPython) and ensure none see [1.0, 2.0].
        reused_id_seen = False
        temp_refs: list[_DummyEmbeddingModel] = []
        for idx in range(25):
            candidate = _DummyEmbeddingModel([float(idx + 10), float(idx + 20)])
            temp_refs.append(candidate)
            if id(candidate) == old_id:
                reused_id_seen = True
            vec = self._run_search(candidate, "chi phí được trừ")
            self.assertEqual(vec, [float(idx + 10), float(idx + 20)])
            self.assertEqual(len(candidate.calls), 1)
            if reused_id_seen:
                break

    def test_embedding_cache_lru_eviction_at_128_and_thread_safety(self):
        model = _DummyEmbeddingModel([0.5, 0.5])
        for idx in range(129):
            self._run_search(model, f"truy vấn thuế số {idx}")
        self.assertEqual(len(model.calls), 129)

        # Query 1 is still in the 128-entry LRU cache (hit).
        self._run_search(model, "truy vấn thuế số 1")
        self.assertEqual(len(model.calls), 129)

        # Query 0 was evicted when query 128 was inserted (miss).
        self._run_search(model, "truy vấn thuế số 0")
        self.assertEqual(len(model.calls), 130)

        # Concurrent lookups share the module patch outside worker threads to avoid mock races.
        _clear_embed_cache()
        concurrent_model = _DummyEmbeddingModel([0.25, 0.75])

        def _concurrent_query(query_vector, temporal_filter, candidate_limit, *, score_threshold=0.30):
            hit = _make_hit(1, "Quy định chung.", score=0.7)
            hit.payload["captured_vector"] = list(query_vector)
            return [hit]

        with (
            patch.object(retriever_module, "embedding_model", concurrent_model),
            patch.object(TemporalRetriever, "_query", side_effect=_concurrent_query),
            patch(
                "app.modules.rag.retrieval.retriever._fetch_explicit_reference_hits",
                return_value=[],
            ),
        ):
            with ThreadPoolExecutor(max_workers=8) as pool:
                futures = [
                    pool.submit(
                        TemporalRetriever._search,
                        f"concurrent-{i % 4}",
                        "2026-01-01",
                        "2026-12-31",
                        10,
                    )
                    for i in range(32)
                ]
                hits_list = [f.result() for f in futures]

        self.assertTrue(
            all(hits[0].payload["captured_vector"] == [0.25, 0.75] for hits in hits_list)
        )
        self.assertLessEqual(len(concurrent_model.calls), 8)

    def test_select_prompt_chunks_skips_already_scored_and_caps_unscored_with_priority(self):
        ranked = [_make_hit(1, "Khoản chi được trừ.", clause_group_id="grp-1", total_parts=2)]
        set_rerank_score(ranked[0], 0.95)

        pre_scored_keep = _make_hit(2, "Đã chấm điểm đạt.", clause="Khoản 2")
        set_rerank_score(pre_scored_keep, 0.80)
        pre_scored_drop = _make_hit(3, "Đã chấm điểm thấp.", clause="Khoản 3")
        set_rerank_score(pre_scored_drop, 0.20)

        split_priority = _make_hit(
            10,
            "Nội dung chuyển tiếp không trùng từ khóa.",
            clause="Khoản 4",
            clause_group_id="grp-1",
            total_parts=2,
            part_index=2,
        )
        clause1_priority = _make_hit(
            11,
            "Quy định chung khác biệt hoàn toàn.",
            clause="Khoản 1",
        )
        ordinary_unscored = [
            _make_hit(100 + i, f"Chi phí tiếp khách điều kiện được trừ mẫu {i}.", clause=f"Khoản {i + 5}")
            for i in range(8)
        ]

        recorded_passages: list[list[str]] = []

        class _FakeScorer:
            def score(self, query: str, passages: list[str]) -> list[float]:
                recorded_passages.append(passages)
                return [0.75] * len(passages)

        selected = select_prompt_chunks(
            "Điều kiện chi phí tiếp khách được trừ khi tính thuế TNDN?",
            ranked,
            [pre_scored_keep, pre_scored_drop, split_priority, clause1_priority, *ordinary_unscored],
            scorer=_FakeScorer(),
        )

        self.assertEqual(len(recorded_passages), 1)
        scored_passages = recorded_passages[0]
        self.assertEqual(len(scored_passages), 6)
        joined = "\n".join(scored_passages)
        self.assertNotIn("Đã chấm điểm đạt.", joined)
        self.assertNotIn("Đã chấm điểm thấp.", joined)
        self.assertIn("Nội dung chuyển tiếp không trùng từ khóa.", joined)
        self.assertIn("Quy định chung khác biệt hoàn toàn.", joined)

        selected_ids = {h.id for h in selected}
        self.assertIn(2, selected_ids)
        self.assertNotIn(3, selected_ids)

    def test_select_prompt_chunks_preserves_small_batches_empty_tokens_and_none_fallback(self):
        ranked = [_make_hit(1, "Nội dung chính.")]
        small_expansions = [_make_hit(2 + i, f"Đoạn mở rộng {i}") for i in range(6)]
        calls: list[int] = []

        class _SmallBatchScorer:
            def score(self, query: str, passages: list[str]) -> list[float]:
                calls.append(len(passages))
                return [0.9] * len(passages)

        selected_small = select_prompt_chunks("Thuế TNDN", ranked, small_expansions, scorer=_SmallBatchScorer())
        self.assertEqual(calls, [6])
        self.assertEqual(len(selected_small), 5)  # Capped by MAX_PROMPT_CHUNKS=5.

        # Empty-token query & passages (> 6 unscored) must not crash BM25Plus pre-filtering.
        punct_expansions = [_make_hit(20 + i, "...") for i in range(8)]
        calls.clear()
        select_prompt_chunks("???", ranked, punct_expansions, scorer=_SmallBatchScorer())
        self.assertEqual(calls, [6])

        # When scorer.score returns None, fallback keeps budgeted ranked_hits + fresh.
        class _NoneScorer:
            def score(self, query: str, passages: list[str]):
                return None

        fallback = select_prompt_chunks("Thuế TNDN", ranked, small_expansions, scorer=_NoneScorer())
        self.assertEqual([h.id for h in fallback], [1, 2, 3, 4, 5])

    def test_reranker_constants_threads_and_shortlist_protection(self):
        self.assertEqual(_RERANKER_MAX_LENGTH, 320)
        self.assertEqual(_RERANKER_BATCH_SIZE, 8)
        self.assertEqual(_RERANK_SHORTLIST_SIZE, 8)

        for cores, expected in ((2, 2), (4, 3), (8, 6), (12, 9)):
            with (
                self.subTest(cores=cores),
                patch.object(settings, "RAG_RERANKER_CPU_THREADS", 0),
                patch("os.cpu_count", return_value=cores),
            ):
                self.assertEqual(_reranker_cpu_threads(), expected)

        # Default limit=6 scores 8 shortlist candidates when no extra explicit refs exist,
        # and explicit form code outside top-8 RRF shortlist is still added and protected.
        generic_hits = [
            _make_hit(
                i,
                f"Quy định chung về khai quyết toán thuế doanh nghiệp số {i}.",
                doc=f"{i}/2025/NĐ-CP",
                score=0.80 - i * 0.01,
            )
            for i in range(1, 13)
        ]
        form_hit = _make_hit(
            99,
            "Phụ lục 03-5/TNDN kê khai thu nhập chuyển nhượng bất động sản.",
            doc="89/2026/TT-BTC",
            article="Phụ lục I",
            clause=None,
            score=0.35,
        )

        scored_batch_lengths: list[int] = []

        class _FakeReranker:
            def score(self, query: str, passages: list[str]) -> list[float]:
                scored_batch_lengths.append(len(passages))
                return [0.9 if "03-5/TNDN" in p else 0.5 for p in passages]

        ranked_generic = _rerank_hits(
            "Chi phí tiếp khách có được trừ không?",
            generic_hits,
            limit=6,
            reranker=_FakeReranker(),
        )
        self.assertEqual(len(ranked_generic), 6)
        self.assertEqual(scored_batch_lengths[0], 8)

        ranked_with_form = _rerank_hits(
            "Khi nào lập phụ lục 03-5/TNDN khi quyết toán?",
            [*generic_hits, form_hit],
            limit=6,
            reranker=_FakeReranker(),
        )
        self.assertIn(99, [h.id for h in ranked_with_form])


class PromptKvCacheOrderingTests(unittest.TestCase):
    """R3: Static prefix ordering for Ollama KV prompt cache reuse."""

    def test_static_prefix_precedes_all_dynamic_blocks(self):
        prompt = build_grounded_answer_prompt(
            question="Thuế suất TNDN năm 2025 và 2026 là bao nhiêu?",
            context="[Nguồn 1]\nThuế suất phổ thông là 20%.",
            period_str="2025-01-01 đến 2026-12-31",
            retry_note="Cần nêu rõ nguồn [1].",
            calc_hint_block="KẾT QUẢ TÍNH THUẾ ĐÃ KIỂM TOÁN: 200 triệu đồng",
            previous_conclusion="Kết luận cũ cần sửa.",
            business_context_block="Ngành nghề: phần mềm",
            attachment_context_block="<<<TAI_LIEU_DINH_KEM>>>\nHóa đơn 100 triệu\n<<<HET_TAI_LIEU_DINH_KEM>>>",
            is_multi_period=True,
        )

        role_idx = prompt.index("Bạn là Trợ lý AI Pháp lý")
        json_idx = prompt.index("YÊU CẦU TRẢ VỀ DUY NHẤT MỘT ĐỐI TƯỢNG JSON HỢP LỆ")
        rules_idx = prompt.index("QUY TẮC BẮT BUỘC:")
        multi_idx = prompt.index("QUY TẮC BẮT BUỘC CHO CÂU HỎI ĐA GIAI ĐOẠN LUẬT:")
        legal_idx = prompt.index("Căn cứ pháp lý truy xuất:")
        period_idx = prompt.index("Kỳ thuế áp dụng:")
        question_idx = prompt.index("Câu hỏi:")
        calc_idx = prompt.index("KẾT QUẢ TÍNH THUẾ ĐÃ KIỂM TOÁN: 200 triệu đồng")
        attach_idx = prompt.index("<<<TAI_LIEU_DINH_KEM>>>")
        retry_idx = prompt.index("LƯU Ý SỬA LẠI:")
        prev_idx = prompt.index("KẾT LUẬN LẦN TRƯỚC")

        self.assertLess(role_idx, json_idx)
        self.assertLess(json_idx, rules_idx)
        self.assertLess(rules_idx, multi_idx)
        self.assertLess(multi_idx, legal_idx)
        self.assertLess(legal_idx, period_idx)
        self.assertLess(period_idx, question_idx)
        self.assertLess(question_idx, calc_idx)
        self.assertLess(calc_idx, attach_idx)
        self.assertLess(attach_idx, retry_idx)
        self.assertLess(retry_idx, prev_idx)

    def test_identical_static_prefix_across_questions_and_multi_period_plus_suffix(self):
        prompt_single_a = build_grounded_answer_prompt(
            question="Câu hỏi A về khấu hao năm 2026?",
            context="[Nguồn 1] Quy định khấu hao.",
            period_str="2026-01-01 đến 2026-12-31",
        )
        prompt_single_b = build_grounded_answer_prompt(
            question="Câu hỏi B về chi phí phúc lợi năm 2025?",
            context="[Nguồn 1] Quy định phúc lợi.",
            period_str="2025-01-01 đến 2025-12-31",
            calc_hint_block="KẾT QUẢ TÍNH THUẾ ĐÃ KIỂM TOÁN: 50 triệu",
        )
        prompt_multi = build_grounded_answer_prompt(
            question="Câu hỏi C đa giai đoạn 2025-2026?",
            context="[Nguồn 1] Quy định chuyển tiếp.",
            period_str="2025-01-01 đến 2026-12-31",
            is_multi_period=True,
        )

        static_end_marker = "Không ghép nhầm thời hạn ưu đãi dự án đầu tư sang mức thuế suất theo quy mô doanh thu."
        prefix_len = prompt_single_a.index(static_end_marker) + len(static_end_marker)
        self.assertGreater(prefix_len, 2500)
        self.assertEqual(prompt_single_a[:prefix_len], prompt_single_b[:prefix_len])
        self.assertEqual(prompt_single_a[:prefix_len], prompt_multi[:prefix_len])

        # Static rules and Qwen3 suffix remain intact.
        for rule_marker in ('0. "answerable":', '1. "used_sources":', '2. "conclusion"'):
            self.assertIn(rule_marker, prompt_single_a[:prefix_len])
        self.assertTrue(prompt_single_a.endswith("\n/no_think"))


class GuardrailListAndClauseRegexTests(unittest.TestCase):
    """R4: Structural multi-clause lists and markdown/inline list prefixes in guardrails."""

    def test_allows_multi_clause_and_article_lists(self):
        chunk = _make_hit(1, "Chi phí được trừ áp dụng theo quy định của Luật Thuế TNDN.")
        cases = [
            "Áp dụng theo các khoản 2, 3 và 5 [1].",
            "Căn cứ khoản 1, 2, 3 và 4 [1].",
            "Thực hiện theo điều 9, 10 [1].",
            "Áp dụng quy định tại điểm 1, 2 hoặc 3 [1].",
        ]
        for conclusion in cases:
            with self.subTest(conclusion=conclusion):
                self.assertEqual(
                    find_ungrounded_numbers(
                        "Chi phí này có được trừ năm 2026 không?",
                        conclusion,
                        [chunk],
                        period_str="2026-01-01 đến 2026-12-31",
                    ),
                    [],
                )

    def test_allows_markdown_and_inline_list_prefixes(self):
        chunk = _make_hit(1, "Chi phí có hóa đơn hợp pháp và thanh toán không dùng tiền mặt được trừ.")
        cases = [
            "1. Có hóa đơn hợp pháp.\n2. Thanh toán không dùng tiền mặt [1].",
            "- 1. Có hóa đơn hợp pháp.\n* 2. Phục vụ hoạt động kinh doanh [1].",
            "**1.** Có hóa đơn hợp pháp.\n**Bước 2.** Lưu giữ chứng từ [1].",
            "Điều kiện áp dụng: (1) có hóa đơn; (2) thanh toán qua ngân hàng. (3) phục vụ kinh doanh [1].",
            "Bước 1) Kiểm tra hóa đơn. Bước 2) Đối chiếu chứng từ [1].",
        ]
        for conclusion in cases:
            with self.subTest(conclusion=conclusion):
                self.assertEqual(
                    find_ungrounded_numbers(
                        "Điều kiện chi phí được trừ năm 2026?",
                        conclusion,
                        [chunk],
                        period_str="2026-01-01 đến 2026-12-31",
                    ),
                    [],
                )

    def test_still_flags_ungrounded_amounts_rates_dates_caps_and_post_ref_numbers(self):
        chunk = _make_hit(
            1,
            "Chi phí phúc lợi được trừ nếu không vượt quá mức trần 10 triệu đồng; thuế suất phổ thông là 20%.",
        )

        # Ungrounded number immediately following a structural reference must still be flagged.
        post_ref = find_ungrounded_numbers(
            "Khoản chi có được trừ không?",
            "Theo khoản 2, 5 triệu đồng được trừ [1].",
            [chunk],
            period_str="2026-01-01 đến 2026-12-31",
        )
        self.assertTrue(any("5" in item for item in post_ref))

        # Hyphenated range after structural reference is not swallowed as clause numbering.
        post_ref_range = find_ungrounded_numbers(
            "Khoản chi có được trừ không?",
            "Theo khoản 1, 12 - 15 triệu đồng được trừ [1].",
            [chunk],
            period_str="2026-01-01 đến 2026-12-31",
        )
        self.assertTrue(any("12" in item or "15" in item for item in post_ref_range))

        # Calendar date after structural reference must still be validated.
        post_ref_date = find_ungrounded_numbers(
            "Hạn nộp hồ sơ?",
            "Theo khoản 2, 31/04/2026 là hạn cuối [1].",
            [chunk],
            period_str="2026-01-01 đến 2026-12-31",
        )
        self.assertTrue(any("31/04/2026" in item for item in post_ref_date))

        # Bold scalar without "." or ")" is NOT a list prefix and must still be flagged.
        bold_scalar = find_ungrounded_numbers(
            "Thời hạn miễn thuế?",
            "Doanh nghiệp được miễn **5** năm [1].",
            [chunk],
            period_str="2026-01-01 đến 2026-12-31",
        )
        self.assertTrue(any("5" in item for item in bold_scalar))

        # Ungrounded rate, ungrounded cap from question, and invalid calendar date are still flagged.
        ungrounded_rate = find_ungrounded_numbers(
            "Thuế suất bao nhiêu?",
            "(1) Áp dụng thuế suất 15% [1].",
            [chunk],
            period_str="2026-01-01 đến 2026-12-31",
        )
        self.assertIn("15%", ungrounded_rate)

        ungrounded_cap = find_ungrounded_numbers(
            "Khoản chi 6 triệu đồng có được trừ không?",
            "1. Khoản chi có mức trần là 6 triệu đồng [1].",
            [chunk],
            period_str="2026-01-01 đến 2026-12-31",
        )
        self.assertIn("6 triệu", ungrounded_cap)

        invalid_date = find_ungrounded_numbers(
            "Hạn nộp hồ sơ?",
            "Hạn nộp là ngày 31 tháng 4 năm 2027 [1].",
            [chunk],
            period_str="2026-01-01 đến 2026-12-31",
        )
        self.assertTrue(any("ngày không có thật" in item for item in invalid_date))

    def test_still_flags_ungrounded_numbers_after_ref_with_den_or_other_units(self):
        chunk_with_15 = _make_hit(1, "Chi phí phúc lợi được trừ tối đa 15 triệu đồng.")

        den_range = find_ungrounded_numbers(
            "Khoản chi có được trừ không?",
            "Theo khoản 1, 10 đến 15 triệu đồng được trừ [1].",
            [chunk_with_15],
            period_str="2026-01-01 đến 2026-12-31",
        )
        self.assertTrue(any("10" in item for item in den_range))

        quarter_count = find_ungrounded_numbers(
            "Thời hạn áp dụng?",
            "Theo khoản 2, 5 quý liên tiếp được gia hạn [1].",
            [chunk_with_15],
            period_str="2026-01-01 đến 2026-12-31",
        )
        self.assertTrue(any("5" in item for item in quarter_count))

        usd_amount = find_ungrounded_numbers(
            "Khoản chi có được trừ không?",
            "Theo khoản 2, 100 USD được trừ [1].",
            [chunk_with_15],
            period_str="2026-01-01 đến 2026-12-31",
        )
        self.assertTrue(any("100" in item for item in usd_amount))


if __name__ == "__main__":
    unittest.main()
