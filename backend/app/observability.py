"""Optional observability integrations (e.g. Sentry)."""

from __future__ import annotations

import os

try:  # pragma: no cover - optional dependency
    import sentry_sdk
except Exception:  # pragma: no cover - sentry optional
    sentry_sdk = None


def init_sentry() -> None:
    """Initialize Sentry if ``SENTRY_DSN`` is provided."""

    if sentry_sdk is None:
        return

    dsn = os.getenv("SENTRY_DSN")
    if not dsn:
        return

    sentry_sdk.init(dsn=dsn, traces_sample_rate=0.1)
