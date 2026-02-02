"""
Leonardo model runner - LOCAL AI LOADING DISABLED.

The local Mistral-7B model loading is disabled. Graph generation is handled
by the OpenAI runner (backend/openai_runner.py) via the generation orchestrator.

Set LEONARDO_USE_OPENAI_RUNNER=true (default) and provide OPENAI_API_KEY to use
the API-based generation.
"""
from __future__ import annotations

import logging

from .generation_orchestrator import GraphRunner

logger = logging.getLogger("leonardo.model_runner")

# Local AI loading is disabled - these imports and model loading code have been removed.
# The OpenAI runner subprocess handles generation when LEONARDO_USE_OPENAI_RUNNER=true.


def get_graph_model_runner() -> GraphRunner:
    """
    Return a no-op runner since local AI loading is disabled.

    The generation orchestrator uses the OpenAI runner subprocess by default
    (LEONARDO_USE_OPENAI_RUNNER=true), so this local runner should not be called.
    If it is called, it returns an error message as JSON.
    """

    def _disabled_runner(prompt: str) -> str:
        logger.warning(
            "Local model runner called but local AI is disabled. "
            "Ensure LEONARDO_USE_OPENAI_RUNNER=true and OPENAI_API_KEY is set.",
            extra={"event": "local_model_disabled"},
        )
        # Return a minimal error response that the orchestrator can parse
        return '{"devices": [], "connections": [], "policy": "mixed-allowed", "_error": "Local AI disabled"}'

    return _disabled_runner


async def warmup_model() -> None:
    """
    No-op warmup since local AI loading is disabled.

    The local Mistral-7B model is not loaded. Graph generation is handled
    by the OpenAI runner subprocess instead.
    """
    logger.info(
        "Local AI loading is disabled - skipping model warmup. "
        "Using OpenAI runner for graph generation.",
        extra={"event": "warmup_skipped_local_ai_disabled"},
    )
