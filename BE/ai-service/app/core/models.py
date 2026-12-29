import time
from typing import Any

from langchain_community.chat_models import ChatOllama
from langchain_community.embeddings import OllamaEmbeddings
import requests

from app.config import settings
from app.core.concurrency import get_request_deadline, remaining_timeout


def is_qwen3_model(model_name: str | None = None) -> bool:
    """Return True when the configured LLM is a Qwen3 variant that defaults to thinking mode."""
    target = settings.LLM_MODEL if model_name is None else model_name
    return target.strip().lower().startswith("qwen3")


class _ConfiguredChatOllama(ChatOllama):
    """ChatOllama wrapper that disables top-level Qwen3 thinking mode via _default_params."""

    timeout: float | int | None = None

    @property
    def _default_params(self) -> dict[str, Any]:
        params = super()._default_params
        if is_qwen3_model(self.model):
            return {**params, "think": False}
        return params


embedding_model = OllamaEmbeddings(
    model=settings.EMBEDDING_MODEL,
    base_url=settings.OLLAMA_BASE_URL,
)


def create_chat_ollama(num_predict: int, *, num_ctx: int | None = None):
    """Build a deterministic ChatOllama client with the requested output token budget."""
    # ChatOllama 0.3.1 has no `seed` field; bound kwargs that are not known params are sent as Ollama options.
    return _ConfiguredChatOllama(
        model=settings.LLM_MODEL,
        temperature=0.0,
        num_ctx=settings.OLLAMA_NUM_CTX if num_ctx is None else num_ctx,
        num_predict=num_predict,
        keep_alive=settings.OLLAMA_KEEP_ALIVE,
        base_url=settings.OLLAMA_BASE_URL,
        timeout=settings.OLLAMA_TIMEOUT_SECONDS,
    ).bind(seed=settings.OLLAMA_SEED)


llm_model = create_chat_ollama(settings.OLLAMA_NUM_PREDICT)
draft_llm_model = create_chat_ollama(settings.OLLAMA_DRAFT_NUM_PREDICT)
# Keep OLLAMA_NUM_CTX identical across clients so Ollama does not reload the runner/KV cache between calls.
extractor_llm_model = create_chat_ollama(settings.OLLAMA_STRUCTURED_TOKENS)
scope_llm_model = create_chat_ollama(settings.RAG_SCOPE_TOKENS)


def apply_model_prompt_suffix(prompt: str) -> str:
    """Disable Qwen3 chain-of-thought (<think>) output when LLM_MODEL is a qwen3 variant."""
    if is_qwen3_model() and not prompt.rstrip().endswith("/no_think"):
        return prompt.rstrip() + "\n/no_think"
    return prompt


def invoke_chat_ollama(
    client: Any,
    prompt: str,
    *,
    deadline: float | None = None,
    orig_client: Any = None,
    orig_invoke: Any = None,
) -> Any:
    """Invoke a ChatOllama (or test-mocked) client while enforcing the active request deadline."""
    effective_deadline = deadline if deadline is not None else get_request_deadline()
    if effective_deadline is not None and time.monotonic() >= effective_deadline:
        raise TimeoutError("Ollama call deadline exceeded.")

    is_mocked = (orig_client is not None and client is not orig_client) or (
        orig_invoke is not None and getattr(client, "invoke", None) != orig_invoke
    )
    try:
        if is_mocked:
            return client.invoke(prompt)
        if effective_deadline is not None and hasattr(client, "bound") and hasattr(client, "kwargs"):
            base_timeout = float(getattr(client.bound, "timeout", None) or settings.OLLAMA_TIMEOUT_SECONDS)
            call_timeout = remaining_timeout(base_timeout, effective_deadline)
            bounded_client = client.bound.model_copy(update={"timeout": call_timeout}).bind(**client.kwargs)
            return bounded_client.invoke(prompt)
        return client.invoke(prompt)
    except requests.exceptions.Timeout as exc:
        raise TimeoutError("Ollama request timed out.") from exc
