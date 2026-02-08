"""Custom FastAPI middlewares."""

from __future__ import annotations

import uuid

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .logging_utils import request_id_ctx_var


class RequestIDMiddleware:
    """Attach a request ID to every request and response.

    Implemented as a pure ASGI middleware (instead of BaseHTTPMiddleware)
    so that dependency cleanup (e.g. ``session.commit()`` in yield-based
    dependencies) runs **before** the response is sent to the client.
    BaseHTTPMiddleware defers dependency cleanup until after the response
    is delivered, which causes race conditions when a client immediately
    reuses a resource created in the preceding request.
    """

    header_name = "x-request-id"

    def __init__(self, app: ASGIApp) -> None:  # pragma: no cover - FastAPI wiring
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:  # pragma: no cover - wiring
        if scope["type"] not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return

        # Extract incoming request-id header (if any)
        request_id: str | None = None
        for header_name, header_value in scope.get("headers", []):
            if header_name.decode("latin-1").lower() == self.header_name:
                request_id = header_value.decode("latin-1")
                break

        if not request_id:
            request_id = str(uuid.uuid4())

        token = request_id_ctx_var.set(request_id)

        async def send_wrapper(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                headers.append(
                    (self.header_name.encode("latin-1"), request_id.encode("latin-1"))
                )
                message["headers"] = headers
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            request_id_ctx_var.reset(token)
