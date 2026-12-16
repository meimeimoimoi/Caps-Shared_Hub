import logging
import math
import os
import threading

from app.config import settings

logger = logging.getLogger(__name__)

_RERANKER_MAX_LENGTH = 320
_RERANKER_BATCH_SIZE = 8


def _reranker_cpu_threads() -> int:
    configured = settings.RAG_RERANKER_CPU_THREADS
    if configured > 0:
        return configured
    return max(2, ((os.cpu_count() or 4) * 3) // 4)


def _resolve_reranker_device(torch_mod) -> str:
    configured = (settings.RAG_RERANKER_DEVICE or "auto").strip().lower()
    if configured and configured != "auto":
        return configured
    return "cuda" if torch_mod.cuda.is_available() else "cpu"


class _CrossEncoderReranker:
    """Thread-safe lazy Cross-Encoder with CPU INT8 dynamic quantization for Vietnamese legal reranking."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._tokenizer = None
        self._model = None
        self._device: str = "cpu"
        self._load_failed = False

    def status(self) -> str:
        if not settings.RAG_RERANKER_ENABLED:
            return "disabled"
        if self._load_failed:
            return "failed"
        return "ok" if self._model is not None else "not_loaded"

    def _ensure_loaded(self) -> None:
        if self._model is not None:
            return
        with self._lock:
            if self._model is not None:
                return
            try:
                self._load()
            except Exception:
                self._load_failed = True
                raise

    @staticmethod
    def _load_pretrained_local_first(loader, model_name: str, **kwargs):
        """Load HuggingFace artifacts from local cache first to avoid startup network round-trips."""
        try:
            return loader.from_pretrained(model_name, local_files_only=True, **kwargs)
        except OSError:
            logger.info(
                "Local HuggingFace cache miss for '%s' (%s); downloading from hub",
                model_name,
                getattr(loader, "__name__", str(loader)),
            )
            return loader.from_pretrained(model_name, local_files_only=False, **kwargs)

    def _load(self) -> None:
        import torch
        from transformers import AutoModelForSequenceClassification, AutoTokenizer

        self._device = _resolve_reranker_device(torch)
        if self._device == "cpu":
            torch.set_num_threads(_reranker_cpu_threads())

        model_name = settings.RAG_RERANKER_MODEL
        tokenizer = self._load_pretrained_local_first(AutoTokenizer, model_name)
        model_kwargs = (
            {"torch_dtype": torch.float16} if self._device.startswith("cuda") else {}
        )
        model = self._load_pretrained_local_first(
            AutoModelForSequenceClassification,
            model_name,
            **model_kwargs,
        ).to(self._device)
        model.eval()

        if self._device == "cpu" and isinstance(model, torch.nn.Module):
            model = torch.ao.quantization.quantize_dynamic(
                model, {torch.nn.Linear}, dtype=torch.qint8
            )

        self._tokenizer = tokenizer
        self._model = model
        logger.info(
            "Loaded Cross-Encoder reranker '%s' on %s", model_name, self._device
        )

    def warmup(self) -> None:
        if not settings.RAG_RERANKER_ENABLED:
            return
        self.score(
            "thuế thu nhập doanh nghiệp", ["Quy định về thuế thu nhập doanh nghiệp."]
        )

    def score(self, query: str, passages: list[str]) -> list[float] | None:
        if not passages or not settings.RAG_RERANKER_ENABLED or self._load_failed:
            return None
        try:
            import torch

            self._ensure_loaded()
            order = sorted(range(len(passages)), key=lambda idx: len(passages[idx]))
            ordered_scores = [0.0] * len(passages)

            with torch.inference_mode():
                for start in range(0, len(order), _RERANKER_BATCH_SIZE):
                    batch_idx = order[start : start + _RERANKER_BATCH_SIZE]
                    pairs = [[query, passages[idx]] for idx in batch_idx]
                    raw_inputs = self._tokenizer(
                        pairs,
                        padding=True,
                        truncation=True,
                        return_tensors="pt",
                        max_length=_RERANKER_MAX_LENGTH,
                    )
                    inputs = {
                        k: (v.to(self._device) if hasattr(v, "to") else v)
                        for k, v in raw_inputs.items()
                    }
                    logits = (
                        self._model(**inputs, return_dict=True).logits.view(-1).float()
                    )
                    for idx, logit in zip(batch_idx, logits.tolist()):
                        clamped = max(-20.0, min(20.0, logit))
                        ordered_scores[idx] = 1.0 / (1.0 + math.exp(-clamped))
            return ordered_scores
        except Exception:
            logger.warning(
                "Cross-Encoder reranker unavailable; falling back to hybrid RRF",
                exc_info=True,
            )
            return None


_reranker = _CrossEncoderReranker()


def reranker_status() -> str:
    """Cross-Encoder state for /readyz; "failed" means chat runs on the hybrid RRF fallback."""
    return _reranker.status()


def warmup_reranker() -> None:
    """Preload Cross-Encoder weights during application startup so the first user query does not stall."""
    _reranker.warmup()
