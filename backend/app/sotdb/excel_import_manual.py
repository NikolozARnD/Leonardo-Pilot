"""
Excel parser for manual equipment registration (Lithuanian ERP / AX format).

Parses equipment Excel files with Lithuanian headers and returns aggregated
unique items with serial numbers collected from the FILL sheet.

Two-sheet strategy:
  1. Aggregated sheet (first sheet / P003478 AX) — one row per purchase-order line,
     may have duplicate item codes across POs.  Good for model/description/manufacturer.
  2. FILL sheet (P003478_AX_LIST_SN_1_FILL) — one row per physical unit,
     has serial numbers and sequential unit counters.

The parser groups by item code (col I / "Prekės Nr"), sums quantities,
and collects serial numbers from the FILL sheet.
"""

import io
import logging
from collections import defaultdict

from openpyxl import load_workbook
from pydantic import BaseModel, Field

logger = logging.getLogger("leonardo.sotdb.excel_import_manual")

# Lithuanian header → canonical field name (lowercased for matching)
HEADER_LT_MAP: dict[str, str] = {
    "prekės nr": "item_code",
    "prekes nr": "item_code",
    "modelis": "model",
    "aprašymas": "description",
    "aprastymas": "description",
    "kiekis": "quantity",
    "produkto pavadinimas": "description_en",
    "gamintojas": "manufacturer",
    "užduoties pavadinimas": "task_name",
    "uzduoties pavadinimas": "task_name",
    "serijos numeris": "serial_number",
    "vieneto kaina": "unit_price",
    "originali valiuta": "currency",
    "qty nr": "qty_number",
}


class ManualExcelItem(BaseModel):
    """Single unique item extracted from the AX equipment Excel."""
    item_code: str
    model: str
    model_code: str
    description: str
    manufacturer: str
    quantity: int
    serial_numbers: list[str] = Field(default_factory=list)
    task_name: str | None = None
    unit_price: float | None = None
    currency: str | None = None


class ManualExcelParseResult(BaseModel):
    """Result of parsing an AX equipment Excel for manual registration."""
    ok: bool = True
    sheet_name: str | None = None
    total_rows: int = 0
    unique_items: list[ManualExcelItem] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)
    unique_manufacturers: list[str] = Field(default_factory=list)


def _normalize_header(raw: str | None) -> str:
    if not raw:
        return ""
    return raw.strip().lower().replace("_", " ").replace("-", " ")


def _pick_sheet(wb, sheet_name: str | None = None):
    """Pick the best worksheet from the workbook.

    Priority: explicit name > sheets with "FILL" > sheets with "SN_1" >
    sheets with "SN" > first sheet.
    """
    if sheet_name and sheet_name in wb.sheetnames:
        return wb[sheet_name]

    names = wb.sheetnames
    for pattern in ["FILL", "SN_1", "SN"]:
        for n in names:
            if pattern in n.upper():
                return wb[n]
    return wb.active


def _find_fill_sheet(wb):
    """Return the FILL sheet if it exists, else None."""
    for n in wb.sheetnames:
        if "FILL" in n.upper():
            return wb[n]
    return None


def _build_col_map(ws) -> dict[int, str]:
    """Read header row and map column indices to canonical field names."""
    col_map: dict[int, str] = {}
    header_row = list(ws.iter_rows(min_row=1, max_row=1, values_only=True))
    if not header_row:
        return col_map
    for col_idx, cell_val in enumerate(header_row[0]):
        normalized = _normalize_header(str(cell_val) if cell_val else None)
        if normalized in HEADER_LT_MAP:
            col_map[col_idx] = HEADER_LT_MAP[normalized]
    return col_map


def _is_empty_serial(val: str) -> bool:
    """Return True if the serial number value is essentially empty."""
    v = val.strip().lower()
    return v in ("", "-", "0", "n/a", "none", "null")


def _safe_str(val) -> str:
    if val is None:
        return ""
    s = str(val).strip()
    if s.startswith("="):
        return ""
    return s


def _safe_float(val) -> float | None:
    if val is None:
        return None
    try:
        return float(val)
    except (ValueError, TypeError):
        return None


def parse_equipment_excel_manual(
    file_bytes: bytes,
    sheet_name: str | None = None,
) -> ManualExcelParseResult:
    """Parse an AX-format equipment Excel for manual registration.

    Returns aggregated unique items grouped by item code, with serial numbers
    collected from the FILL sheet when available.
    """
    try:
        wb = load_workbook(io.BytesIO(file_bytes), read_only=True, data_only=True)
    except Exception as exc:
        return ManualExcelParseResult(ok=False, errors=[f"Failed to open Excel file: {exc}"])

    # Determine which sheet to use for the main item list
    main_ws = _pick_sheet(wb, sheet_name)
    if main_ws is None:
        return ManualExcelParseResult(ok=False, errors=["No worksheet found"])

    fill_ws = _find_fill_sheet(wb)
    # If the picked sheet IS the fill sheet, also try to find the aggregated sheet
    # (first sheet) for cleaner data
    agg_ws = None
    if fill_ws and main_ws.title == fill_ws.title and len(wb.sheetnames) > 1:
        # Use the first sheet as aggregated source
        agg_ws = wb[wb.sheetnames[0]]

    # ---- Parse the main / aggregated sheet ----
    primary_ws = agg_ws or main_ws
    col_map = _build_col_map(primary_ws)

    if not col_map:
        return ManualExcelParseResult(ok=False, errors=[
            "Could not detect Lithuanian column headers. "
            "Expected headers like: 'Prekės Nr', 'Modelis', 'Aprašymas', 'Kiekis', 'Gamintojas'"
        ])

    errors: list[str] = []
    total_rows = 0

    # Accumulator: item_code → {fields, quantity_sum, serial_numbers}
    items: dict[str, dict] = {}
    qty_sums: dict[str, int] = defaultdict(int)

    for row_idx, row in enumerate(primary_ws.iter_rows(min_row=2, values_only=True), start=2):
        fields: dict = {}
        for col_idx, field_name in col_map.items():
            if col_idx < len(row):
                val = row[col_idx]
                if val is not None:
                    s = _safe_str(val)
                    if not s:
                        continue
                    if field_name == "quantity":
                        try:
                            fields[field_name] = int(float(s))
                        except (ValueError, TypeError):
                            fields[field_name] = 1
                    elif field_name == "unit_price":
                        fields[field_name] = _safe_float(val)
                    else:
                        fields[field_name] = s

        item_code = fields.get("item_code", "").strip()
        if not item_code:
            continue

        total_rows += 1
        qty = fields.get("quantity", 1)
        qty_sums[item_code] += qty

        if item_code not in items:
            items[item_code] = {
                "item_code": item_code,
                "model": fields.get("model", ""),
                "description": fields.get("description", ""),
                "description_en": fields.get("description_en", ""),
                "manufacturer": fields.get("manufacturer", ""),
                "task_name": fields.get("task_name"),
                "unit_price": fields.get("unit_price"),
                "currency": fields.get("currency"),
                "serial_numbers": [],
            }
            # Collect serial from main sheet row if present
            sn = fields.get("serial_number", "")
            if sn and not _is_empty_serial(sn):
                items[item_code]["serial_numbers"].append(sn)
        else:
            # Collect serial if present on duplicate rows
            sn = fields.get("serial_number", "")
            if sn and not _is_empty_serial(sn):
                items[item_code]["serial_numbers"].append(sn)

    # ---- Collect serial numbers from FILL sheet if available ----
    if fill_ws and fill_ws.title != primary_ws.title:
        fill_col_map = _build_col_map(fill_ws)
        for row_idx, row in enumerate(fill_ws.iter_rows(min_row=2, values_only=True), start=2):
            fields_fill: dict = {}
            for col_idx, field_name in fill_col_map.items():
                if col_idx < len(row):
                    val = row[col_idx]
                    if val is not None:
                        s = _safe_str(val)
                        if s:
                            fields_fill[field_name] = s

            item_code = fields_fill.get("item_code", "").strip()
            sn = fields_fill.get("serial_number", "")

            if item_code and item_code in items and sn and not _is_empty_serial(sn):
                # Avoid duplicates
                if sn not in items[item_code]["serial_numbers"]:
                    items[item_code]["serial_numbers"].append(sn)

    # ---- Build final item list ----
    result_items: list[ManualExcelItem] = []
    manufacturers_set: set[str] = set()

    for item_code, data in items.items():
        desc = data.get("description_en") or data.get("description") or ""
        manufacturer = data.get("manufacturer", "")

        try:
            item = ManualExcelItem(
                item_code=item_code,
                model=data.get("model") or item_code,
                model_code=item_code,
                description=desc,
                manufacturer=manufacturer,
                quantity=qty_sums.get(item_code, 1),
                serial_numbers=data.get("serial_numbers", []),
                task_name=data.get("task_name"),
                unit_price=data.get("unit_price"),
                currency=data.get("currency"),
            )
            result_items.append(item)
            if manufacturer:
                manufacturers_set.add(manufacturer)
        except Exception as exc:
            errors.append(f"Item '{item_code}': {exc}")

    return ManualExcelParseResult(
        ok=len(result_items) > 0,
        sheet_name=primary_ws.title,
        total_rows=total_rows,
        unique_items=result_items,
        errors=errors,
        unique_manufacturers=sorted(manufacturers_set),
    )
