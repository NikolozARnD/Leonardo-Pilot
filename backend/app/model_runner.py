from __future__ import annotations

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

_model: torch.nn.Module | None = None
_tokenizer: AutoTokenizer | None = None
_lock = threading.Lock()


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

    text = tokenizer.decode(output_ids[0], skip_special_tokens=True)
    return text


def get_graph_model_runner() -> GraphRunner:
    """Return a callable that matches GraphRunner and uses the fine-tuned model."""

    def _runner(prompt: str) -> str:
        return _cached_generate(prompt)

    return _runner
