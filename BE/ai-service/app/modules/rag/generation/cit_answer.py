"""Render simple annual estimates from validated amounts and period-filtered evidence."""
from app.modules.rag.calculation.cit_calculator import CitEstimate, estimate_cit

from app.core.cit_math import format_vnd_human
from app.core.legal_params import parse_rate_schedule
from app.modules.rag.generation.formatting import (
    _ModelAnswer, _format_three_part_answer, _outcome, build_citations,
)
from app.modules.rag.query.cit_conversation import CitCase
from app.modules.rag.retrieval.rate_selector import _is_rate_definition_chunk
from app.modules.rag.retrieval.retriever import is_cit_base, is_cit_method
from app.modules.rag.tools.cit_tools import taxable_from_revenue
from app.schemas.statuses import AnswerStatus


def _rate_source(case: CitCase, hits: list):
    # A single general clause is insufficient to rule out missing revenue brackets.
    matches = {}
    for hit in hits:
        if not any(_is_rate_definition_chunk(hit)):
            continue
        schedule = parse_rate_schedule(hit.payload["text_content"])
        if case.rate is not None:
            if case.rate in schedule.rates:
                return case.rate, hit
        elif case.revenue is not None:
            for bracket in schedule.brackets:
                if bracket.covers(case.revenue):
                    matches.setdefault(bracket.rate, hit)
    if case.rate is None and len(matches) == 1:
        return next(iter(matches.items()))
    return case.rate, None


def answer_cit_case(case: CitCase, hits: list, period: str) -> dict:
    if missing := case.missing():
        return _outcome(AnswerStatus.NEED_CLARIFICATION, missing)
    method = next(filter(is_cit_method, hits), None)
    base_source = next(filter(is_cit_base, hits), None)
    rate, rate_source = _rate_source(case, hits)
    base = case.taxable
    if base is None:
        base = taxable_from_revenue(case.revenue, case.expenses, case.other or 0, 0, case.loss or 0)
    estimate = estimate_cit(base, rate)
    return _render_estimate(case, estimate, period, method, base_source, rate_source)


def _render_estimate(case: CitCase, estimate: CitEstimate, period: str, method, base_source, rate_source) -> dict:
    base, rate = estimate.taxable, estimate.rate
    used = []

    def cite(hit):
        if not hit:
            return ""
        if hit not in used:
            used.append(hit)
        return f" [{used.index(hit) + 1}]"

    rows = ["Kết quả theo kịch bản giả định của bạn."] if case.scenario else []
    money = format_vnd_human
    if case.taxable is None:
        expression = f"{money(case.revenue)} − {money(case.expenses)}"
        if case.other:
            expression += f" + {money(case.other)}"
        if case.loss:
            expression += f" − {money(case.loss)}"
        if case.expenses + (case.loss or 0) > case.revenue + (case.other or 0):
            expression = f"max(0, {expression})"
        missing = [label for label, value in (
            ("thu nhập khác", case.other), ("lỗ kết chuyển", case.loss),
            ("thu nhập được miễn thuế", None),
        ) if value is None]
        rows.append("Tạm tính các khoản chưa cung cấp sau bằng 0 đồng: " + ", ".join(missing) + ".")
        rows.append(f"Thu nhập tính thuế tạm tính = {expression} = {money(base)}{cite(base_source)}.")
        if not base_source:
            rows.append("Chưa tìm thấy căn cứ trực tiếp cho bước xác định thu nhập này.")
    else:
        rows.append(f"Thu nhập tính thuế bạn cung cấp là {money(base)}.")
    if rate is None:
        if case.revenue is None:
            return _outcome(AnswerStatus.NEED_CLARIFICATION,
                            "Bạn cho biết thuế suất áp dụng hoặc doanh thu làm căn cứ xác định thuế suất?")
        rows.append("Chưa đủ căn cứ xác định một mức thuế suất duy nhất nên chưa thể chốt số thuế.")
    else:
        pct = f"{rate:g}".replace(".", ",") + "%"
        if case.rate is not None:
            rows.append(f"Tạm tính theo thuế suất {pct} bạn cung cấp. Chưa xác minh điều kiện áp dụng cho doanh nghiệp.")
            if rate_source:
                rows.append(f"Văn bản có quy định mức {pct}{cite(rate_source)}.")
            else:
                rows.append("Chưa tìm thấy căn cứ trực tiếp cho mức thuế suất này trong kỳ.")
        else:
            rows.append(f"Tạm dùng mức {pct}{cite(rate_source)}, với giả định doanh thu trên là doanh thu làm căn cứ và doanh nghiệp đủ điều kiện áp dụng.")
        if method or case.rate is not None:
            rows.append(f"Thuế TNDN ước tính trước các khoản giảm = {money(base)} × {pct} = {money(estimate.amount)}{cite(method)}.")
        if not method:
            rows.append("Chưa tìm thấy căn cứ trực tiếp về phương pháp tính trong kỳ này.")
    if not method or rate is None:
        return _outcome(AnswerStatus.REJECTED, "\n".join(rows), build_citations(used))
    answer = _ModelAnswer(conclusion="\n".join(rows))
    return _outcome(AnswerStatus.ANSWERED,
                    _format_three_part_answer(answer, case.summary(), used, period),
                    build_citations(used))
