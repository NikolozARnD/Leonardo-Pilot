"""Custom FastAPI middlewares."""

from __future__ import annotations

import uuid

from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.types import ASGIApp

from .logging_utils import request_id_ctx_var


class RequestIDMiddleware(BaseHTTPMiddleware):
    """Attach a request ID to every request and response."""

    header_name = "x-request-id"

    def __init__(self, app: ASGIApp) -> None:  # pragma: no cover - FastAPI wiring
        super().__init__(app)

    async def dispatch(self, request: Request, call_next):  # pragma: no cover - wiring
        incoming = request.headers.get(self.header_name)
        request_id = incoming or str(uuid.uuid4())
        request.state.request_id = request_id
        token = request_id_ctx_var.set(request_id)
        try:
            response = await call_next(request)
        finally:
            request_id_ctx_var.reset(token)

        response.headers[self.header_name] = request_id
        return response

