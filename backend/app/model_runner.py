from __future__ import annotations

import asyncio
from functools import lru_cache
from pathlib import Path

from peft import AutoPeftModelForCausalLM
from transformers import AutoTokenizer

MODEL_DIR = Path(__file__).parents[1] / "Leonardo"


@lru_cache(maxsize=1)
def _load_model_and_tokenizer():
    model = AutoPeftModelForCausalLM.from_pretrained(MODEL_DIR, device_map="auto")
    tokenizer = AutoTokenizer.from_pretrained(MODEL_DIR)
    return model, tokenizer


def generate_sync(prompt: str, max_new_tokens: int = 1024) -> str:
    model, tokenizer = _load_model_and_tokenizer()
    inputs = tokenizer(prompt, return_tensors="pt").to(model.device)
    outputs = model.generate(
        **inputs,
        max_new_tokens=max_new_tokens,
        do_sample=True,
        temperature=0.2,
        top_p=0.9,
        pad_token_id=tokenizer.eos_token_id,
    )
    return tokenizer.decode(outputs[0], skip_special_tokens=True)


async def hf_model_runner(prompt: str) -> str:
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(None, generate_sync, prompt)
