from __future__ import annotations

import asyncio
import logging
import os
import threading
from functools import lru_cache
from typing import Tuple

import torch
from peft import PeftModel
from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig

from .generation_orchestrator import GraphRunner

_BASE_MODEL_ID = os.getenv("LEONARDO_BASE_MODEL", "mistralai/Mistral-7B-v0.1")
_ADAPTER_PATH = os.getenv(
    "LEONARDO_ADAPTER_PATH",
    str(
        __import__("pathlib").Path(__file__).resolve().parents[1]
        / "Leonardo"
        / "mistral_grpo_production"
        / "checkpoint-2100"
    ),
)

logger = logging.getLogger("leonardo.model_runner")

_model: torch.nn.Module | None = None
_tokenizer: AutoTokenizer | None = None
_lock = threading.Lock()


def _debug_cuda_status() -> None:
    import torch

    try:
        print(
            "CUDA status:",
            "available=", torch.cuda.is_available(),
            "device_count=", torch.cuda.device_count(),
            "current_device=", torch.cuda.current_device() if torch.cuda.is_available() else None,
            flush=True,
        )
    except Exception as exc:
        print("CUDA status check failed:", repr(exc), flush=True)


def _load_model_once() -> Tuple[torch.nn.Module, AutoTokenizer]:
    global _model, _tokenizer
    if _model is not None and _tokenizer is not None:
        return _model, _tokenizer

    with _lock:
        if _model is not None and _tokenizer is not None:
            return _model, _tokenizer

        quant_config = BitsAndBytesConfig(
            load_in_4bit=True,
            bnb_4bit_compute_dtype=torch.bfloat16,
        )

        _debug_cuda_status()

        base = AutoModelForCausalLM.from_pretrained(
            _BASE_MODEL_ID,
            device_map="auto",
            quantization_config=quant_config,
            torch_dtype=torch.bfloat16,
        )
        model = PeftModel.from_pretrained(base, _ADAPTER_PATH)
        model.eval()

        tokenizer = AutoTokenizer.from_pretrained(_BASE_MODEL_ID)
        if tokenizer.pad_token is None:
            tokenizer.pad_token = tokenizer.eos_token

        _model, _tokenizer = model, tokenizer
        return _model, _tokenizer


@lru_cache(maxsize=32)
def _cached_generate(prompt: str) -> str:
    model, tokenizer = _load_model_once()

    device = next(model.parameters()).device
    inputs = tokenizer(
        prompt,
        return_tensors="pt",
        truncation=True,
        max_length=4096,
    ).to(device)

    with torch.no_grad():
        output_ids = model.generate(
            **inputs,
            max_new_tokens=1024,
            do_sample=True,
            temperature=0.2,
            top_p=0.9,
            pad_token_id=tokenizer.eos_token_id,
        )

    input_len = inputs["input_ids"].shape[1]
    generated = output_ids[:, input_len:]
    text = tokenizer.decode(generated[0], skip_special_tokens=True)
    return text


def get_graph_model_runner() -> GraphRunner:
    """Return a callable that matches GraphRunner and uses the fine-tuned model."""

    def _runner(prompt: str) -> str:
        return _cached_generate(prompt)

    return _runner


async def warmup_model() -> None:
    """
    Load the graph model and run a tiny generation once at startup.

    This is called from FastAPI's startup hook so that the first
    user request does not incur model load + compile latency.
    """
    logger.info("Starting graph model warmup...", extra={"event": "warmup_start"})

    def _init() -> None:
        # Force weights + tokenizer to load
        _load_model_once()
        # Optionally do a tiny generation to build any internal caches
        try:
            _cached_generate("Warm up Leonardo graph model. Return {}.")
        except Exception:
            # If warmup generation fails, keep the model loaded but log the issue
            logger.exception(
                "Warmup generation failed", extra={"event": "warmup_generate_failed"}
            )

    loop = asyncio.get_running_loop()
    await loop.run_in_executor(None, _init)

    logger.info("Graph model warmup complete", extra={"event": "warmup_done"})
