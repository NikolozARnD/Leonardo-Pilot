"""
Excel proposal parser for SoT-DB device import.

Parses equipment proposal Excel files and returns normalized, deduplicated product rows.

Standard format (5 columns):
  Model Code/Product Code | Model | Description | Qty | Manufacturer

Qty handling: The Qty column often contains Excel formulas acting as running
counters (1, 2, 3...) for grouped rows. The actual quantity of a product is
determined by COUNTING the number of rows sharing the same Model Code.
"""

import io
import logging
from collections import defaultdict
from typing import Any

from openpyxl import load_workbook
from pydantic import BaseModel, Field

logger = logging.getLogger("leonardo.sotdb.excel_import")


class ExcelProductRow(BaseModel):
    """Single deduplicated product row extracted from an equipment proposal Excel."""
    row_number: int
    supplier: str | None = None
    manufacturer: str | None = None
    model_code: str | None = None
    model: str | None = None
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
    list_price: str | None = None
    cost_price: str | None = None
    currency: str | None = None


class ExcelParseResult(BaseModel):
    """Result of parsing an equipment proposal Excel."""
    ok: bool = True
    sheet_name: str | None = None
    total_rows: int = 0
    unique_products: int = 0
    products: list[ExcelProductRow] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)
    unique_manufacturers: list[str] = Field(default_factory=list)
    unique_suppliers: list[str] = Field(default_factory=list)
    duplicates_merged: int = 0


# Column header aliases → canonical field mapping
_HEADER_MAP: dict[str, str] = {
    # Standard format
    "model code/product code": "model_code",
    "model code / product code": "model_code",
    "product code": "model_code",
    "model code": "model_code",
    "modelcode": "model_code",
    "part number": "model_code",
    "partnumber": "model_code",
    "model": "model",
    "description": "description",
    "qty": "quantity",
    "quantity": "quantity",
    "manufacturer": "manufacturer",
    # Legacy format extras
    "supplier": "supplier",
    "descriptionen": "description_en",
    "description en": "description_en",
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

    1. Detect column mapping from header row
    2. Extract all rows (using data_only=True for formula resolution)
    3. Deduplicate by model_code — quantity = COUNT of rows per model code
    4. Return unique product list with manufacturers
    """
    try:
        wb = load_workbook(io.BytesIO(file_bytes), read_only=True, data_only=True)
    except Exception as exc:
        return ExcelParseResult(ok=False, errors=[f"Failed to open Excel file: {exc}"])

    ws = wb[sheet_name] if sheet_name and sheet_name in wb.sheetnames else wb.active
    if ws is None:
        return ExcelParseResult(ok=False, errors=["No worksheet found"])

    # --- Detect column mapping from header row ---
    col_map: dict[int, str] = {}
    header_row = list(ws.iter_rows(min_row=1, max_row=1, values_only=True))[0]
    for col_idx, cell_val in enumerate(header_row):
        normalized = _normalize_header(str(cell_val) if cell_val else None)
        if normalized in _HEADER_MAP:
            col_map[col_idx] = _HEADER_MAP[normalized]

    if not col_map:
        return ExcelParseResult(ok=False, errors=[
            "Could not detect column headers. Expected: "
            "'Model Code/Product Code', 'Model', 'Description', 'Qty', 'Manufacturer'"
        ])

    # --- Extract all data rows ---
    errors: list[str] = []
    total_data_rows = 0

    # Group rows by model_code: first occurrence keeps the data, count = quantity
    grouped: dict[str, dict[str, Any]] = {}
    row_counts: dict[str, int] = defaultdict(int)

    for row_idx, row in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
        fields: dict[str, Any] = {"row_number": row_idx}
        for col_idx, field_name in col_map.items():
            if col_idx < len(row):
                val = row[col_idx]
                if val is not None:
                    # Skip formula strings that weren't resolved
                    str_val = str(val).strip()
                    if field_name == "quantity" and str_val.startswith("="):
                        continue  # formula not resolved, we count rows instead
                    if field_name == "quantity":
                        try:
                            fields[field_name] = int(float(str_val))
                        except (ValueError, TypeError):
                            pass  # ignore, we count rows
                    else:
                        fields[field_name] = str_val if str_val else None

        model_code = fields.get("model_code")
        model = fields.get("model")
        # For backward compat: also check manufacturer (legacy format has no model_code)
        manufacturer = fields.get("manufacturer")
        if not model_code and not model and not manufacturer:
            continue

        total_data_rows += 1
        key = (model_code or model or "").strip()
        if not key:
            # Legacy format fallback: use manufacturer + description as key
            key = f"{manufacturer or ''}:{fields.get('description', '')}".strip()
            if key == ":":
                continue

        row_counts[key] += 1
        if key not in grouped:
            grouped[key] = fields

    # --- Build deduplicated product list ---
    products: list[ExcelProductRow] = []
    manufacturers_set: set[str] = set()
    suppliers_set: set[str] = set()

    for key, fields in grouped.items():
        # Quantity = number of rows with this model code
        fields["quantity"] = row_counts[key]

        try:
            product = ExcelProductRow(**fields)
            products.append(product)
            if product.manufacturer:
                manufacturers_set.add(product.manufacturer)
            if product.supplier:
                suppliers_set.add(product.supplier)
        except Exception as exc:
            errors.append(f"Row {fields.get('row_number', '?')}: {exc}")

    duplicates_merged = total_data_rows - len(grouped)

    return ExcelParseResult(
        ok=len(products) > 0,
        sheet_name=ws.title,
        total_rows=total_data_rows,
        unique_products=len(products),
        products=products,
        errors=errors,
        unique_manufacturers=sorted(manufacturers_set),
        unique_suppliers=sorted(suppliers_set),
        duplicates_merged=duplicates_merged,
    )
