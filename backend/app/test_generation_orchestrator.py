"""Tests for the generation orchestrator helpers."""

import pytest

from .generation_orchestrator import (
    GenerationContext,
    GenerationRequest,
    _build_context_payload,
    _summarize_current_graph,
    build_system_prompt,
)
from .test_fixtures import simple_graph, studio_graph


def test_system_prompt_initial():
    req = GenerationRequest(instruction="Create a simple camera setup")
    prompt = build_system_prompt(req)
    assert "new graph" in prompt.lower()


def test_system_prompt_incremental():
    g = simple_graph()
    context = GenerationContext(currentGraph=g, mode="incremental")
    req = GenerationRequest(instruction="Add a monitor", context=context)
    prompt = build_system_prompt(req)
    assert "modifying" in prompt.lower() or "existing" in prompt.lower()


def test_summarize_graph():
    g = simple_graph()
    summary = _summarize_current_graph(g)
    assert "2" in summary  # 2 devices
    assert "1" in summary  # 1 connection


def test_summarize_graph_studio():
    g = studio_graph()
    summary = _summarize_current_graph(g)
    assert "7" in summary  # 7 devices
    assert "6" in summary  # 6 connections


def test_context_payload_structure():
    g = simple_graph()
    context = GenerationContext(currentGraph=g, mode="incremental", projectId="proj-1")
    req = GenerationRequest(instruction="Add a router", context=context)
    prompt = build_system_prompt(req)
    summary = _summarize_current_graph(g)
    payload = _build_context_payload(req, prompt, summary, None)
    assert payload is not None
    assert "_meta" in payload
    assert "instruction" in payload["_meta"]
    assert "mode" in payload["_meta"]


def test_context_payload_none_when_no_context():
    req = GenerationRequest(instruction="Create a graph")
    prompt = build_system_prompt(req)
    payload = _build_context_payload(req, prompt, None, None)
    assert payload is None
