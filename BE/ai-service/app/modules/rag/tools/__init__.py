"""Native Ollama tool-calling registry, calculators, and dispatcher for CIT calculations."""

from app.modules.rag.tools.cap_tools import register_cap_tools
from app.modules.rag.tools.cit_tools import register_cit_tools
from app.modules.rag.tools.dispatcher import (
    ToolDispatchResult,
    build_default_registry,
    dispatch_tax_tools,
)
from app.modules.rag.tools.formula_tools import register_formula_tools
from app.modules.rag.tools.registry import TaxToolContext, TaxToolSpec, ToolRegistry

__all__ = [
    "TaxToolContext",
    "TaxToolSpec",
    "ToolDispatchResult",
    "ToolRegistry",
    "build_default_registry",
    "dispatch_tax_tools",
    "register_cap_tools",
    "register_cit_tools",
    "register_formula_tools",
]
