from pathlib import Path

import pytest


@pytest.fixture
def appendix_parser(monkeypatch):
    from src import appendix, file_processing

    def process(path, operation):
        assert operation == "crawler_appendix"
        return {"entries": appendix.parse_attachment(Path(path))}

    monkeypatch.setattr(file_processing, "process_path", process)
