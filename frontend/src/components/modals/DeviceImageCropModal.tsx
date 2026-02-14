// frontend/src/components/modals/DeviceImageCropModal.tsx
/**
 * Modal for cropping / panning / scaling a device type image to match
 * the device U-height.  The user selects an image file, then adjusts
 * it inside a highlighted U-size bounding box.  On "Apply" the cropped
 * region is exported as a PNG blob and handed back to the caller.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Called with the final cropped PNG blob when the user clicks Apply. */
  onApply: (blob: Blob) => void;
  /** The device U-height – determines the crop region aspect ratio. */
  uHeight: number;
  /** Which face this is for (display label). */
  face: "front" | "rear";
  /** Optional existing image URL for re-cropping. */
  existingImageUrl?: string | null;
}

// Standard 19" rack unit: ~482 mm wide, 44.45 mm per U
const RACK_WIDTH_MM = 482;
const U_HEIGHT_MM = 44.45;

// Preview area sizing
const PREVIEW_WIDTH = 460;
const PX_PER_U = 24; // matches MasterCanvas unitHeightPx

export default function DeviceImageCropModal({
  open,
  onClose,
  onApply,
  uHeight,
  face,
  existingImageUrl,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);

  // Transform state: scale and position of image within the crop area
  const [scale, setScale] = useState(1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);

  // Dragging state
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0, ox: 0, oy: 0 });

  // Compute crop box dimensions in preview pixels
  const cropHeight = uHeight * PX_PER_U;
  const aspectRatio = RACK_WIDTH_MM / (uHeight * U_HEIGHT_MM);
  const cropWidth = Math.min(PREVIEW_WIDTH, cropHeight * aspectRatio);
  // Center crop box in canvas
  const canvasWidth = PREVIEW_WIDTH;
  const canvasHeight = Math.max(cropHeight + 80, 200);
  const cropX = (canvasWidth - cropWidth) / 2;
  const cropY = (canvasHeight - cropHeight) / 2;

  // Load existing image if provided
  useEffect(() => {
    if (open && existingImageUrl && !imageFile) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        setImage(img);
        // Fit image to crop box
        const fitScale = Math.max(cropWidth / img.width, cropHeight / img.height);
        setScale(fitScale);
        setOffsetX(cropX + (cropWidth - img.width * fitScale) / 2);
        setOffsetY(cropY + (cropHeight - img.height * fitScale) / 2);
      };
      img.src = existingImageUrl;
    }
  }, [open, existingImageUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reset when modal closes
  useEffect(() => {
    if (!open) {
      setImage(null);
      setImageFile(null);
      setScale(1);
      setOffsetX(0);
      setOffsetY(0);
    }
  }, [open]);

  const handleFileSelect = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (!file.type.startsWith("image/")) return;
      setImageFile(file);

      const img = new Image();
      img.onload = () => {
        setImage(img);
        // Fit image to cover the crop box
        const fitScale = Math.max(cropWidth / img.width, cropHeight / img.height);
        setScale(fitScale);
        setOffsetX(cropX + (cropWidth - img.width * fitScale) / 2);
        setOffsetY(cropY + (cropHeight - img.height * fitScale) / 2);
      };
      img.src = URL.createObjectURL(file);
    },
    [cropWidth, cropHeight, cropX, cropY],
  );

  // Draw the preview canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvasWidth, canvasHeight);

    // Dark background
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    // Draw the image if loaded
    if (image) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, canvasWidth, canvasHeight);
      ctx.clip();
      ctx.drawImage(image, offsetX, offsetY, image.width * scale, image.height * scale);
      ctx.restore();
    }

    // Dim area outside crop box
    ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
    // Top
    ctx.fillRect(0, 0, canvasWidth, cropY);
    // Bottom
    ctx.fillRect(0, cropY + cropHeight, canvasWidth, canvasHeight - cropY - cropHeight);
    // Left
    ctx.fillRect(0, cropY, cropX, cropHeight);
    // Right
    ctx.fillRect(cropX + cropWidth, cropY, canvasWidth - cropX - cropWidth, cropHeight);

    // U-height grid lines inside crop box
    ctx.strokeStyle = "rgba(52, 211, 153, 0.4)";
    ctx.lineWidth = 1;
    for (let u = 0; u <= uHeight; u++) {
      const y = cropY + u * PX_PER_U;
      ctx.beginPath();
      ctx.moveTo(cropX, y);
      ctx.lineTo(cropX + cropWidth, y);
      ctx.stroke();
    }

    // U labels
    ctx.fillStyle = "rgba(52, 211, 153, 0.7)";
    ctx.font = "10px monospace";
    ctx.textAlign = "right";
    for (let u = 0; u < uHeight; u++) {
      const y = cropY + u * PX_PER_U + PX_PER_U / 2 + 3;
      ctx.fillText(`U${uHeight - u}`, cropX - 4, y);
    }

    // Crop box border (highlighted)
    ctx.strokeStyle = "#34d399";
    ctx.lineWidth = 2;
    ctx.strokeRect(cropX, cropY, cropWidth, cropHeight);

    // Corner handles
    const handleSize = 8;
    ctx.fillStyle = "#34d399";
    const corners = [
      [cropX, cropY],
      [cropX + cropWidth, cropY],
      [cropX, cropY + cropHeight],
      [cropX + cropWidth, cropY + cropHeight],
    ];
    for (const [cx, cy] of corners) {
      ctx.fillRect(cx - handleSize / 2, cy - handleSize / 2, handleSize, handleSize);
    }

    // Instruction text if no image
    if (!image) {
      ctx.fillStyle = "#64748b";
      ctx.font = "14px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Select an image file to begin", canvasWidth / 2, canvasHeight / 2);
    }
  }, [image, scale, offsetX, offsetY, canvasWidth, canvasHeight, cropX, cropY, cropWidth, cropHeight, uHeight]);

  // Pan handling
  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (!image) return;
      setDragging(true);
      dragStart.current = { x: e.clientX, y: e.clientY, ox: offsetX, oy: offsetY };
    },
    [image, offsetX, offsetY],
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!dragging) return;
      const dx = e.clientX - dragStart.current.x;
      const dy = e.clientY - dragStart.current.y;
      setOffsetX(dragStart.current.ox + dx);
      setOffsetY(dragStart.current.oy + dy);
    },
    [dragging],
  );

  const handleMouseUp = useCallback(() => {
    setDragging(false);
  }, []);

  // Zoom with mouse wheel
  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      if (!image) return;
      e.preventDefault();
      const delta = e.deltaY > 0 ? 0.95 : 1.05;
      const newScale = Math.max(0.05, Math.min(10, scale * delta));

      // Zoom toward center of crop box
      const cx = cropX + cropWidth / 2;
      const cy = cropY + cropHeight / 2;
      const newOffsetX = cx - (cx - offsetX) * (newScale / scale);
      const newOffsetY = cy - (cy - offsetY) * (newScale / scale);

      setScale(newScale);
      setOffsetX(newOffsetX);
      setOffsetY(newOffsetY);
    },
    [image, scale, offsetX, offsetY, cropX, cropY, cropWidth, cropHeight],
  );

  // Scale slider
  const handleScaleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (!image) return;
      const newScale = parseFloat(e.target.value);
      // Zoom toward center of crop box
      const cx = cropX + cropWidth / 2;
      const cy = cropY + cropHeight / 2;
      const newOffsetX = cx - (cx - offsetX) * (newScale / scale);
      const newOffsetY = cy - (cy - offsetY) * (newScale / scale);
      setScale(newScale);
      setOffsetX(newOffsetX);
      setOffsetY(newOffsetY);
    },
    [image, scale, offsetX, offsetY, cropX, cropY, cropWidth, cropHeight],
  );

  // Export cropped region
  const handleApply = useCallback(() => {
    if (!image) return;

    // Render the crop region at higher resolution for quality
    const exportScale = 2;
    const exportW = Math.round(cropWidth * exportScale);
    const exportH = Math.round(cropHeight * exportScale);

    const offscreen = document.createElement("canvas");
    offscreen.width = exportW;
    offscreen.height = exportH;
    const ctx = offscreen.getContext("2d");
    if (!ctx) return;

    // Draw the image with the same transform, offset to crop region origin
    const drawX = (offsetX - cropX) * exportScale;
    const drawY = (offsetY - cropY) * exportScale;
    const drawW = image.width * scale * exportScale;
    const drawH = image.height * scale * exportScale;
    ctx.drawImage(image, drawX, drawY, drawW, drawH);

    offscreen.toBlob(
      (blob) => {
        if (blob) onApply(blob);
      },
      "image/png",
      1,
    );
  }, [image, scale, offsetX, offsetY, cropX, cropY, cropWidth, cropHeight, onApply]);

  if (!open) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10001,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,.6)",
      }}
    >
      <div
        style={{
          background: "#0b1220",
          border: "1px solid #26324b",
          borderRadius: 12,
          width: canvasWidth + 60,
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 8px 32px rgba(0,0,0,.5)",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "14px 20px",
            borderBottom: "1px solid #1e293b",
          }}
        >
          <h3 style={{ margin: 0, color: "#e2e8f0", fontSize: 15 }}>
            Adjust {face === "front" ? "Front" : "Rear"} Image ({uHeight}U)
          </h3>
          <button
            onClick={onClose}
            style={{
              background: "transparent",
              border: "none",
              color: "#64748b",
              cursor: "pointer",
              fontSize: 20,
              lineHeight: 1,
              padding: "4px 8px",
            }}
          >
            &#10005;
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: "16px 20px", overflowY: "auto", flex: 1 }}>
          {/* File picker */}
          <div style={{ marginBottom: 12, display: "flex", alignItems: "center", gap: 10 }}>
            <button
              onClick={() => fileInputRef.current?.click()}
              style={{
                padding: "7px 14px",
                borderRadius: 6,
                border: "none",
                background: "#3b82f6",
                color: "#fff",
                cursor: "pointer",
                fontSize: 13,
              }}
            >
              Choose File
            </button>
            <span style={{ color: "#94a3b8", fontSize: 12 }}>
              {imageFile ? imageFile.name : "PNG or JPEG"}
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg"
              onChange={handleFileSelect}
              style={{ display: "none" }}
            />
          </div>

          {/* Canvas area */}
          <div
            style={{
              border: "1px solid #334155",
              borderRadius: 8,
              overflow: "hidden",
              cursor: image ? (dragging ? "grabbing" : "grab") : "default",
              userSelect: "none",
            }}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
          >
            <canvas
              ref={canvasRef}
              width={canvasWidth}
              height={canvasHeight}
              onWheel={handleWheel}
              style={{ display: "block" }}
            />
          </div>

          {/* Scale slider */}
          {image && (
            <div style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ color: "#94a3b8", fontSize: 12, flexShrink: 0 }}>Scale:</span>
              <input
                type="range"
                min="0.05"
                max="5"
                step="0.01"
                value={scale}
                onChange={handleScaleChange}
                style={{ flex: 1, accentColor: "#34d399" }}
              />
              <span style={{ color: "#e2e8f0", fontSize: 12, minWidth: 40, textAlign: "right" }}>
                {(scale * 100).toFixed(0)}%
              </span>
            </div>
          )}

          <div style={{ marginTop: 8, color: "#64748b", fontSize: 11 }}>
            Drag to pan, scroll to zoom. Green border = device boundary ({uHeight}U).
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            gap: 8,
            padding: "12px 20px",
            borderTop: "1px solid #1e293b",
          }}
        >
          <button
            onClick={onClose}
            style={{
              padding: "8px 16px",
              borderRadius: 6,
              border: "1px solid #475569",
              background: "transparent",
              color: "#94a3b8",
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            Cancel
          </button>
          <button
            onClick={handleApply}
            disabled={!image}
            style={{
              padding: "8px 16px",
              borderRadius: 6,
              border: "none",
              background: image ? "#059669" : "#475569",
              color: "#fff",
              cursor: image ? "pointer" : "not-allowed",
              fontSize: 13,
            }}
          >
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}
