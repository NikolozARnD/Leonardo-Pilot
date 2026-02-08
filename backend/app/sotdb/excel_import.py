"""
Excel proposal parser for SoT-DB device import.

Parses supplier/manufacturer equipment lists and returns normalized product rows.
Does NOT create any database records — that is handled by the import endpoint
which calls the existing SotDbRepository methods.
"""

import io
import logging
from typing import Any

from openpyxl import load_workbook
from pydantic import BaseModel, Field

logger = logging.getLogger("leonardo.sotdb.excel_import")


class ExcelProductRow(BaseModel):
    """Single product row extracted from an equipment proposal Excel."""
    row_number: int
    supplier: str | None = None
    manufacturer: str | None = None
    model_code: str | None = None
    description: str | None = None
    description_en: str | None = None
    quantity: int = 1
    weight: str | None = None
    height: str | None = None
    length: str | None = None
    width: str | None = None
    power: str | None = None
    material_id: str | None = None
    part_number: str | None = None
    # Pricing fields (informational, not stored in SoT-DB)
    list_price: str | None = None
    cost_price: str | None = None
    currency: str | None = None


class ExcelParseResult(BaseModel):
    """Result of parsing an equipment proposal Excel."""
    ok: bool = True
    sheet_name: str | None = None
    total_rows: int = 0
    products: list[ExcelProductRow] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)
    # Unique values for preview
    unique_manufacturers: list[str] = Field(default_factory=list)
    unique_suppliers: list[str] = Field(default_factory=list)


# Column header aliases → canonical field mapping
_HEADER_MAP: dict[str, str] = {
    "supplier": "supplier",
    "manufacturer": "manufacturer",
    "modelcode": "model_code",
    "model code": "model_code",
    "model": "model_code",
    "part number": "model_code",
    "partnumber": "model_code",
    "description": "description",
    "descriptionen": "description_en",
    "description en": "description_en",
    "quantity": "quantity",
    "qty": "quantity",
    "weight": "weight",
    "height": "height",
    "length": "length",
    "width": "width",
    "power": "power",
    "materialid": "material_id",
    "material id": "material_id",
    "axid": "part_number",
    "t1list": "list_price",
    "t1cost": "cost_price",
    "t2list": "list_price",
    "t2cost": "cost_price",
    "isocurency": "currency",
    "currency": "currency",
}


def _normalize_header(raw: str | None) -> str:
    if not raw:
        return ""
    return raw.strip().lower().replace("_", " ").replace("-", " ")


def parse_equipment_excel(file_bytes: bytes, sheet_name: str | None = None) -> ExcelParseResult:
    """
    Parse an equipment proposal Excel file.

    Detects column mapping from headers in row 1, then extracts product rows.
    Skips rows where both manufacturer and model_code are empty.
    """
    try:
        wb = load_workbook(io.BytesIO(file_bytes), read_only=True, data_only=True)
    except Exception as exc:
        return ExcelParseResult(ok=False, errors=[f"Failed to open Excel file: {exc}"])

    ws = wb[sheet_name] if sheet_name and sheet_name in wb.sheetnames else wb.active
    if ws is None:
        return ExcelParseResult(ok=False, errors=["No worksheet found"])

    # --- Detect column mapping from header row ---
    col_map: dict[int, str] = {}  # column_index -> field_name
    header_row = list(ws.iter_rows(min_row=1, max_row=1, values_only=True))[0]
    for col_idx, cell_val in enumerate(header_row):
        normalized = _normalize_header(str(cell_val) if cell_val else None)
        if normalized in _HEADER_MAP:
            col_map[col_idx] = _HEADER_MAP[normalized]

    if not col_map:
        return ExcelParseResult(ok=False, errors=["Could not detect column headers. Expected: Supplier, Manufacturer, ModelCode, Description, Quantity"])

    # --- Extract data rows ---
    products: list[ExcelProductRow] = []
    errors: list[str] = []
    manufacturers_set: set[str] = set()
    suppliers_set: set[str] = set()

    for row_idx, row in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
        fields: dict[str, Any] = {"row_number": row_idx}
        for col_idx, field_name in col_map.items():
            if col_idx < len(row):
                val = row[col_idx]
                if val is not None:
                    # For quantity, try int conversion
                    if field_name == "quantity":
                        try:
                            fields[field_name] = int(float(str(val)))
                        except (ValueError, TypeError):
                            fields[field_name] = 1
                    else:
                        fields[field_name] = str(val).strip() if val else None

        # Skip empty rows
        mfr = fields.get("manufacturer")
        model = fields.get("model_code")
        if not mfr and not model:
            continue

        try:
            product = ExcelProductRow(**fields)
            products.append(product)
            if product.manufacturer:
                manufacturers_set.add(product.manufacturer)
            if product.supplier:
                suppliers_set.add(product.supplier)
        except Exception as exc:
            errors.append(f"Row {row_idx}: {exc}")

    return ExcelParseResult(
        ok=len(products) > 0,
        sheet_name=ws.title,
        total_rows=len(products),
        products=products,
        errors=errors,
        unique_manufacturers=sorted(manufacturers_set),
        unique_suppliers=sorted(suppliers_set),
    )
