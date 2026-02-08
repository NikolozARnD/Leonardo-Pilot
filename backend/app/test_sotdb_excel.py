"""Unit tests for SoT-DB Excel import parser.

Tests cover:
- ExcelProductRow Pydantic model validation
- ExcelParseResult model defaults
- Header normalization function
- Header mapping completeness
- parse_equipment_excel with real in-memory Excel files
- Edge cases: missing headers, empty rows, bad quantities, large files
"""

import io
import pytest

try:
    from openpyxl import Workbook
    _HAS_OPENPYXL = True
except ImportError:
    _HAS_OPENPYXL = False

import importlib.util
import os
import sys

_HAS_EXCEL_IMPORT = False
try:
    _excel_path = os.path.join(os.path.dirname(__file__), "sotdb", "excel_import.py")
    _espec = importlib.util.spec_from_file_location("app.sotdb.excel_import", _excel_path)
    _excel_mod = importlib.util.module_from_spec(_espec)
    sys.modules.setdefault("app.sotdb.excel_import", _excel_mod)
    _espec.loader.exec_module(_excel_mod)
    ExcelProductRow = _excel_mod.ExcelProductRow
    ExcelParseResult = _excel_mod.ExcelParseResult
    _normalize_header = _excel_mod._normalize_header
    _HEADER_MAP = _excel_mod._HEADER_MAP
    parse_equipment_excel = _excel_mod.parse_equipment_excel
    _HAS_EXCEL_IMPORT = True
except Exception:
    pass


def _make_excel_bytes(headers: list[str], rows: list[list], sheet_name: str = "Sheet1") -> bytes:
    """Create a minimal .xlsx file in memory for testing."""
    wb = Workbook()
    ws = wb.active
    ws.title = sheet_name
    ws.append(headers)
    for row in rows:
        ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Pydantic model tests
# ---------------------------------------------------------------------------

@pytest.mark.skipif(not _HAS_EXCEL_IMPORT, reason="Excel import module not available")
class TestExcelProductRow:
    """Tests for ExcelProductRow Pydantic model."""

    def test_minimal_row(self):
        row = ExcelProductRow(row_number=2)
        assert row.row_number == 2
        assert row.supplier is None
        assert row.manufacturer is None
        assert row.quantity == 1

    def test_full_row(self):
        row = ExcelProductRow(
            row_number=3,
            supplier="Supplier A",
            manufacturer="Sony",
            model_code="HDC-3500",
            description="4K Camera",
            description_en="4K Studio Camera",
            quantity=5,
            weight="15kg",
            height="2U",
            length="500mm",
            width="483mm",
            power="200W",
            material_id="MAT-001",
            part_number="PN-001",
            list_price="10000",
            cost_price="8000",
            currency="USD",
        )
        assert row.manufacturer == "Sony"
        assert row.model_code == "HDC-3500"
        assert row.quantity == 5
        assert row.weight == "15kg"
        assert row.list_price == "10000"
        assert row.currency == "USD"

    def test_quantity_defaults_to_one(self):
        row = ExcelProductRow(row_number=1)
        assert row.quantity == 1


@pytest.mark.skipif(not _HAS_EXCEL_IMPORT, reason="Excel import module not available")
class TestExcelParseResult:
    """Tests for ExcelParseResult Pydantic model."""

    def test_default_result(self):
        result = ExcelParseResult()
        assert result.ok is True
        assert result.total_rows == 0
        assert result.products == []
        assert result.errors == []
        assert result.unique_manufacturers == []
        assert result.unique_suppliers == []

    def test_error_result(self):
        result = ExcelParseResult(ok=False, errors=["Bad file"])
        assert result.ok is False
        assert result.errors == ["Bad file"]

    def test_with_products(self):
        products = [ExcelProductRow(row_number=2, manufacturer="Sony")]
        result = ExcelParseResult(
            total_rows=1,
            products=products,
            unique_manufacturers=["Sony"],
        )
        assert result.total_rows == 1
        assert len(result.products) == 1
        assert result.unique_manufacturers == ["Sony"]


# ---------------------------------------------------------------------------
# Header normalization
# ---------------------------------------------------------------------------

@pytest.mark.skipif(not _HAS_EXCEL_IMPORT, reason="Excel import module not available")
class TestHeaderNormalization:
    """Tests for _normalize_header."""

    def test_basic_normalization(self):
        assert _normalize_header("Manufacturer") == "manufacturer"
        assert _normalize_header("Model Code") == "model code"

    def test_strip_whitespace(self):
        assert _normalize_header("  Supplier  ") == "supplier"

    def test_replace_underscores(self):
        assert _normalize_header("model_code") == "model code"

    def test_replace_hyphens(self):
        assert _normalize_header("model-code") == "model code"

    def test_empty_and_none(self):
        assert _normalize_header("") == ""
        assert _normalize_header(None) == ""

    def test_case_insensitive(self):
        assert _normalize_header("MANUFACTURER") == "manufacturer"
        assert _normalize_header("Model CODE") == "model code"


@pytest.mark.skipif(not _HAS_EXCEL_IMPORT, reason="Excel import module not available")
class TestHeaderMap:
    """Tests for _HEADER_MAP completeness."""

    def test_has_core_mappings(self):
        assert "supplier" in _HEADER_MAP
        assert "manufacturer" in _HEADER_MAP
        assert "model" in _HEADER_MAP
        assert "modelcode" in _HEADER_MAP
        assert "model code" in _HEADER_MAP
        assert "description" in _HEADER_MAP
        assert "quantity" in _HEADER_MAP
        assert "qty" in _HEADER_MAP

    def test_has_dimension_mappings(self):
        assert "weight" in _HEADER_MAP
        assert "height" in _HEADER_MAP
        assert "length" in _HEADER_MAP
        assert "width" in _HEADER_MAP
        assert "power" in _HEADER_MAP

    def test_has_pricing_mappings(self):
        assert "currency" in _HEADER_MAP
        assert "t1list" in _HEADER_MAP
        assert "t1cost" in _HEADER_MAP

    def test_has_id_mappings(self):
        assert "materialid" in _HEADER_MAP
        assert "material id" in _HEADER_MAP
        assert "part number" in _HEADER_MAP
        assert "partnumber" in _HEADER_MAP

    def test_all_values_are_valid_fields(self):
        valid_fields = set(ExcelProductRow.model_fields.keys()) - {"row_number"}
        for header, field in _HEADER_MAP.items():
            assert field in valid_fields, f"Header '{header}' maps to unknown field '{field}'"


# ---------------------------------------------------------------------------
# Full parsing tests (require openpyxl)
# ---------------------------------------------------------------------------

@pytest.mark.skipif(not _HAS_EXCEL_IMPORT or not _HAS_OPENPYXL, reason="Excel import or openpyxl not available")
class TestParseEquipmentExcel:
    """Tests for parse_equipment_excel function."""

    def test_basic_parse(self):
        data = _make_excel_bytes(
            ["Manufacturer", "Model Code", "Description", "Quantity"],
            [
                ["Sony", "HDC-3500", "4K Camera", 2],
                ["Blackmagic", "ATEM-4ME", "Production Switcher", 1],
            ],
        )
        result = parse_equipment_excel(data)
        assert result.ok is True
        assert result.total_rows == 2
        assert len(result.products) == 2
        assert result.products[0].manufacturer == "Sony"
        assert result.products[0].model_code == "HDC-3500"
        assert result.products[0].quantity == 2
        assert result.products[1].manufacturer == "Blackmagic"

    def test_unique_manufacturers_and_suppliers(self):
        data = _make_excel_bytes(
            ["Supplier", "Manufacturer", "Model Code"],
            [
                ["Acme", "Sony", "HDC-3500"],
                ["Acme", "Sony", "HDC-4300"],
                ["Beta", "Blackmagic", "ATEM-4ME"],
            ],
        )
        result = parse_equipment_excel(data)
        assert sorted(result.unique_manufacturers) == ["Blackmagic", "Sony"]
        assert sorted(result.unique_suppliers) == ["Acme", "Beta"]

    def test_skip_empty_rows(self):
        """Rows with no manufacturer AND no model_code should be skipped."""
        data = _make_excel_bytes(
            ["Manufacturer", "Model Code", "Description"],
            [
                ["Sony", "HDC-3500", "Camera"],
                [None, None, "Just a description"],
                ["Blackmagic", "ATEM-4ME", "Switcher"],
            ],
        )
        result = parse_equipment_excel(data)
        assert result.total_rows == 2

    def test_row_with_manufacturer_only(self):
        """Row with manufacturer but no model should be included."""
        data = _make_excel_bytes(
            ["Manufacturer", "Model Code", "Description"],
            [
                ["Sony", None, "Camera system"],
            ],
        )
        result = parse_equipment_excel(data)
        assert result.total_rows == 1
        assert result.products[0].manufacturer == "Sony"

    def test_row_with_model_only(self):
        """Row with model_code but no manufacturer should be included."""
        data = _make_excel_bytes(
            ["Manufacturer", "Model Code"],
            [
                [None, "HDC-3500"],
            ],
        )
        result = parse_equipment_excel(data)
        assert result.total_rows == 1
        assert result.products[0].model_code == "HDC-3500"

    def test_quantity_conversion(self):
        """Quantity field should convert to int correctly."""
        data = _make_excel_bytes(
            ["Manufacturer", "Model Code", "Qty"],
            [
                ["Sony", "HDC-3500", 3],
                ["Sony", "HDC-4300", "2.0"],
                ["Sony", "HDC-5500", "invalid"],
            ],
        )
        result = parse_equipment_excel(data)
        assert result.products[0].quantity == 3
        assert result.products[1].quantity == 2
        assert result.products[2].quantity == 1  # Fallback to 1

    def test_quantity_float_conversion(self):
        data = _make_excel_bytes(
            ["Manufacturer", "Model Code", "Quantity"],
            [
                ["Sony", "HDC-3500", 2.5],
            ],
        )
        result = parse_equipment_excel(data)
        assert result.products[0].quantity == 2  # truncated int

    def test_no_recognized_headers(self):
        data = _make_excel_bytes(
            ["Col A", "Col B", "Col C"],
            [["x", "y", "z"]],
        )
        result = parse_equipment_excel(data)
        assert result.ok is False
        assert len(result.errors) > 0
        assert "column headers" in result.errors[0].lower()

    def test_invalid_file_bytes(self):
        result = parse_equipment_excel(b"not an excel file")
        assert result.ok is False
        assert len(result.errors) > 0
        assert "failed to open" in result.errors[0].lower()

    def test_empty_file(self):
        result = parse_equipment_excel(b"")
        assert result.ok is False

    def test_sheet_name_selection(self):
        wb = Workbook()
        ws1 = wb.active
        ws1.title = "Summary"
        ws1.append(["Note"])
        ws1.append(["This is a summary"])

        ws2 = wb.create_sheet("Products")
        ws2.append(["Manufacturer", "Model Code", "Quantity"])
        ws2.append(["Sony", "HDC-3500", 2])

        buf = io.BytesIO()
        wb.save(buf)

        result = parse_equipment_excel(buf.getvalue(), sheet_name="Products")
        assert result.ok is True
        assert result.total_rows == 1
        assert result.products[0].manufacturer == "Sony"
        assert result.sheet_name == "Products"

    def test_nonexistent_sheet_falls_back_to_active(self):
        data = _make_excel_bytes(
            ["Manufacturer", "Model Code"],
            [["Sony", "HDC-3500"]],
        )
        result = parse_equipment_excel(data, sheet_name="NonExistent")
        # Should fall back to active sheet
        assert result.ok is True
        assert result.total_rows == 1

    def test_aliased_headers(self):
        """Test that header aliases like 'Model' and 'Part Number' work."""
        data = _make_excel_bytes(
            ["Manufacturer", "Model", "Qty"],
            [["Sony", "HDC-3500", 1]],
        )
        result = parse_equipment_excel(data)
        assert result.ok is True
        assert result.products[0].model_code == "HDC-3500"

    def test_part_number_alias(self):
        data = _make_excel_bytes(
            ["Manufacturer", "Part Number", "Quantity"],
            [["Sony", "HDC-3500", 1]],
        )
        result = parse_equipment_excel(data)
        assert result.ok is True
        assert result.products[0].model_code == "HDC-3500"

    def test_description_en_field(self):
        data = _make_excel_bytes(
            ["Manufacturer", "Model Code", "DescriptionEN"],
            [["Sony", "HDC-3500", "4K Studio Camera"]],
        )
        result = parse_equipment_excel(data)
        assert result.ok is True
        assert result.products[0].description_en == "4K Studio Camera"

    def test_pricing_fields(self):
        data = _make_excel_bytes(
            ["Manufacturer", "Model Code", "T1List", "T1Cost", "ISOCurency"],
            [["Sony", "HDC-3500", "10000", "8000", "USD"]],
        )
        result = parse_equipment_excel(data)
        assert result.ok is True
        assert result.products[0].list_price == "10000"
        assert result.products[0].cost_price == "8000"
        assert result.products[0].currency == "USD"

    def test_dimension_fields(self):
        data = _make_excel_bytes(
            ["Manufacturer", "Model Code", "Weight", "Height", "Width", "Power"],
            [["Sony", "HDC-3500", "15kg", "2U", "483mm", "200W"]],
        )
        result = parse_equipment_excel(data)
        assert result.ok is True
        p = result.products[0]
        assert p.weight == "15kg"
        assert p.height == "2U"
        assert p.width == "483mm"
        assert p.power == "200W"

    def test_material_id_field(self):
        data = _make_excel_bytes(
            ["Manufacturer", "Model Code", "MaterialID"],
            [["Sony", "HDC-3500", "MAT-001"]],
        )
        result = parse_equipment_excel(data)
        assert result.ok is True
        assert result.products[0].material_id == "MAT-001"

    def test_many_products(self):
        """Test parsing a realistic number of products."""
        rows = [[f"Mfr-{i}", f"Model-{i}", f"Description {i}", 1] for i in range(100)]
        data = _make_excel_bytes(
            ["Manufacturer", "Model Code", "Description", "Quantity"],
            rows,
        )
        result = parse_equipment_excel(data)
        assert result.ok is True
        assert result.total_rows == 100
        assert len(result.products) == 100

    def test_row_numbers_are_correct(self):
        data = _make_excel_bytes(
            ["Manufacturer", "Model Code"],
            [
                ["Sony", "HDC-3500"],
                [None, None],  # skipped
                ["Blackmagic", "ATEM-4ME"],
            ],
        )
        result = parse_equipment_excel(data)
        assert result.products[0].row_number == 2  # first data row
        assert result.products[1].row_number == 4  # third data row (row 3 skipped)

    def test_whitespace_in_values_trimmed(self):
        data = _make_excel_bytes(
            ["Manufacturer", "Model Code"],
            [["  Sony  ", "  HDC-3500  "]],
        )
        result = parse_equipment_excel(data)
        assert result.products[0].manufacturer == "Sony"
        assert result.products[0].model_code == "HDC-3500"

    def test_empty_products_result_not_ok(self):
        """If all rows are empty (manufacturer+model both None), result.ok should be False."""
        data = _make_excel_bytes(
            ["Manufacturer", "Model Code"],
            [
                [None, None],
                [None, None],
            ],
        )
        result = parse_equipment_excel(data)
        assert result.ok is False
        assert result.total_rows == 0
