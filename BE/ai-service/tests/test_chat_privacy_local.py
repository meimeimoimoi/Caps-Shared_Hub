from app.modules.rag.query.chat_privacy import filter_text, relevant_history
from app.schemas.chat_dto import ChatHistoryTurn


def test_keep_monetary_amounts_and_remove_identifiers():
    value = filter_text("120000000 đồng, 120.000.000 đồng, 012345678901 và a@example.test")
    assert "120000000 đồng" in value
    assert "120.000.000 đồng" in value
    assert "012345678901" not in value
    assert "a@example.test" not in value


def test_short_reference_uses_the_last_six_pairs():
    history = [ChatHistoryTurn(role=role, content=f"turn {n}")
               for n in range(20) for role in ("user", "assistant")]
    result = relevant_history("Khoản đó thì sao?", history)
    assert len(result) == 12
    assert result[0].content == "turn 14"
    assert result[-1].content == "turn 19"


def test_subject_switch_drops_old_assumptions():
    history = [ChatHistoryTurn(role="user", content="Giả sử doanh thu 120000000 đồng")]
    assert relevant_history("Đổi công ty, thuế năm 2026?", history) is None
    history.append(ChatHistoryTurn(role="user", content="Đổi công ty, thuế năm 2026?"))
    assert relevant_history("Khoản đó?", history) == history[1:]


def test_compare_files_keeps_distinct_source_rows_and_excludes_identifiers():
    from app.modules.rag.query.chat_privacy import document_excerpts
    result = document_excerpts("So sánh doanh thu", [
        "CCCD: 123456789012\nDoanh thu 120000000 đồng", "Doanh thu 150.000.000 đồng",
    ])
    assert "[Tệp 1, dòng 2] Doanh thu 120000000 đồng" in result
    assert "[Tệp 2, dòng 1] Doanh thu 150.000.000 đồng" in result
    assert "123456789012" not in result


def test_reset_phrases_match_workflow_and_rag_when_switching_company():
    previous = ChatHistoryTurn(role="user", content="Giả định doanh thu 120000000 đồng")
    for text in ("Công ty khác", "Doanh nghiệp khác", "Bỏ qua nội dung trước"):
        new = ChatHistoryTurn(role="user", content=text + ", chi phí dịch vụ năm 2026?")
        assert relevant_history(new.content, [previous]) is None
        assert relevant_history("Khoản đó?", [previous, new]) == [new]


def test_punctuation_does_not_conceal_an_identifier_or_strip_a_monetary_amount():
    text = filter_text("Số 012345678901, doanh thu 120000000 đồng, 120.000.000 đồng. Số 012345678901.")
    assert "012345678901" not in text
    assert "120000000 đồng" in text and "120.000.000 đồng" in text


def test_private_field_only_discards_its_sentence_and_remaining_line():
    question = "Chi phí 120000000 đồng và 120.000.000 đồng."
    assert filter_text(question + " CCCD: 012345678901. Địa chỉ: secret") == question
    assert filter_text("Tên doanh nghiệp: secret. CCCD: 012345678901") == ""
    assert filter_text("Tên doanh nghiệp: secret\n" + question) == question
