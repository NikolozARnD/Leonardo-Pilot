"""
WebSocket Message Optimizer for Python Backend

Provides bandwidth optimization for WebSocket communication:
1. Strips None values from payloads before transmission
2. Estimates payload sizes for bandwidth comparison

This matches the frontend wsMessageOptimizer.ts for consistent optimization.
"""

from __future__ import annotations

import json
from typing import Any, Dict, List, Optional, Set, Tuple


def strip_nulls(
    value: Any,
    *,
    keep_empty_lists: bool = True,
    keep_empty_dicts: bool = False,
    max_depth: int = 50,
    _seen: Optional[Set[int]] = None,
    _depth: int = 0,
) -> Any:
    """
    Recursively strips None values from a dictionary or list.

    This reduces WebSocket payload size significantly for objects
    with many optional fields (e.g., Device, Connection, Port).

    Args:
        value: The value to strip nulls from
        keep_empty_lists: Keep empty lists [] (default: True)
        keep_empty_dicts: Keep empty dicts {} (default: False)
        max_depth: Maximum recursion depth (default: 50)

    Returns:
        Cleaned value with None values removed
    """
    if _seen is None:
        _seen = set()

    # Prevent infinite recursion
    if _depth > max_depth:
        return value

    # Primitives pass through (except None)
    if value is None:
        return None  # Caller will filter this out

    if not isinstance(value, (dict, list)):
        return value

    # Detect circular references
    obj_id = id(value)
    if obj_id in _seen:
        return None
    _seen.add(obj_id)

    try:
        if isinstance(value, list):
            # Filter out None elements, recurse into nested objects
            filtered = [
                v for v in [
                    strip_nulls(
                        item,
                        keep_empty_lists=keep_empty_lists,
                        keep_empty_dicts=keep_empty_dicts,
                        max_depth=max_depth,
                        _seen=_seen,
                        _depth=_depth + 1,
                    )
                    for item in value
                ]
                if v is not None
            ]

            if not keep_empty_lists and len(filtered) == 0:
                return None
            return filtered

        if isinstance(value, dict):
            # Strip None values from dict
            result = {}
            for key, val in value.items():
                cleaned = strip_nulls(
                    val,
                    keep_empty_lists=keep_empty_lists,
                    keep_empty_dicts=keep_empty_dicts,
                    max_depth=max_depth,
                    _seen=_seen,
                    _depth=_depth + 1,
                )
                if cleaned is not None:
                    result[key] = cleaned

            if not keep_empty_dicts and len(result) == 0:
                return None
            return result
    finally:
        _seen.discard(obj_id)

    return value


def optimize_message(message: Dict[str, Any]) -> Dict[str, Any]:
    """
    Optimizes a message for WebSocket transmission by stripping None values.

    Args:
        message: The message dict to optimize

    Returns:
        Optimized message with None values removed
    """
    return strip_nulls(message, keep_empty_lists=True, keep_empty_dicts=False) or {}


def optimize_operation(operation: Dict[str, Any]) -> Dict[str, Any]:
    """
    Optimizes an operation payload for WebSocket transmission.

    Args:
        operation: The operation dict to optimize

    Returns:
        Optimized operation with None values removed from payload
    """
    result = {}
    for key, value in operation.items():
        if value is None:
            continue
        if key == "payload" and isinstance(value, dict):
            optimized_payload = strip_nulls(value, keep_empty_lists=True)
            if optimized_payload:
                result[key] = optimized_payload
        else:
            result[key] = value
    return result


def estimate_json_size(data: Any) -> int:
    """
    Estimates the byte size of a JSON payload.
    Useful for bandwidth comparison.

    Args:
        data: The data to measure

    Returns:
        Estimated size in bytes
    """
    return len(json.dumps(data, separators=(',', ':')).encode('utf-8'))


def compute_bandwidth_savings(
    original: Any,
    optimized: Any,
) -> Dict[str, int]:
    """
    Computes bandwidth savings from optimization.

    Args:
        original: Original unoptimized data
        optimized: Optimized data

    Returns:
        Dict with originalBytes, optimizedBytes, savedBytes, savingsPercent
    """
    original_bytes = estimate_json_size(original)
    optimized_bytes = estimate_json_size(optimized)
    saved_bytes = original_bytes - optimized_bytes
    savings_percent = (
        round((saved_bytes / original_bytes) * 100)
        if original_bytes > 0
        else 0
    )

    return {
        "originalBytes": original_bytes,
        "optimizedBytes": optimized_bytes,
        "savedBytes": saved_bytes,
        "savingsPercent": savings_percent,
    }
