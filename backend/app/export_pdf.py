"""Backend endpoint for converting SVG to vector PDF."""

from __future__ import annotations

import io
import logging

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

logger = logging.getLogger("leonardo.export_pdf")

router = APIRouter(prefix="/api/export", tags=["export"])


class CanvasPdfExportRequest(BaseModel):
    svg: str
    filename: str = "canvas-export.pdf"


@router.post("/canvas-pdf")
async def export_canvas_pdf(request: CanvasPdfExportRequest):
    """Convert SVG string to vector PDF for large-format printing."""
    if not request.svg or not request.svg.strip():
        raise HTTPException(status_code=400, detail="SVG content is required")

    svg_bytes = request.svg.encode("utf-8")
    filename = request.filename if request.filename.endswith(".pdf") else f"{request.filename}.pdf"

    # Try cairosvg first (best vector fidelity)
    try:
        import cairosvg  # type: ignore[import-untyped]

        pdf_bytes = cairosvg.svg2pdf(bytestring=svg_bytes)
        return StreamingResponse(
            io.BytesIO(pdf_bytes),
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except ImportError:
        logger.info("cairosvg not available, trying svglib+reportlab fallback")
    except Exception as e:
        logger.warning("cairosvg conversion failed: %s", e)

    # Fallback: svglib + reportlab
    try:
        from svglib.svglib import svg2rlg  # type: ignore[import-untyped]
        from reportlab.graphics import renderPDF  # type: ignore[import-untyped]

        svg_io = io.BytesIO(svg_bytes)
        drawing = svg2rlg(svg_io)
        if drawing is None:
            raise HTTPException(status_code=500, detail="Failed to parse SVG with svglib")

        pdf_io = io.BytesIO()
        renderPDF.drawToFile(drawing, pdf_io, fmt="PDF")
        pdf_io.seek(0)

        return StreamingResponse(
            pdf_io,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except ImportError:
        raise HTTPException(
            status_code=501,
            detail="PDF conversion requires cairosvg or svglib+reportlab. Install with: pip install cairosvg",
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error("PDF conversion failed: %s", e)
        raise HTTPException(status_code=500, detail=f"PDF conversion failed: {str(e)}")
