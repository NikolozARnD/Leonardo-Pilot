"""Unit tests for the Excel import parser."""

import importlib.util
import io
import sys

import pytest
from openpyxl import Workbook


def _make_excel_bytes(rows: list, sheet_name: str = "Sheet1") -> bytes:
    """Helper to create an in-memory Excel file."""
    wb = Workbook()
    ws = wb.active
    ws.title = sheet_name
    for row in rows:
        ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# Import the excel_import module directly to avoid pulling in the full app
# package (which requires fastapi, sqlalchemy, etc.).
_spec = importlib.util.spec_from_file_location(
    "excel_import",
    "backend/app/sotdb/excel_import.py",
)
_mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_mod)
parse_equipment_excel = _mod.parse_equipment_excel


class TestParseEquipmentExcel:
    def test_basic_parsing(self):
        data = [
            ["Supplier", "Manufacturer", "ModelCode", "Description", "Quantity"],
            ["Acme Corp", "Sony", "HDC-3500", "4K Camera System", 2],
            ["Acme Corp", "Blackmagic", "ATEM 4 M/E", "Production Switcher", 1],
        ]
        result = parse_equipment_excel(_make_excel_bytes(data))
        assert result.ok is True
        assert result.total_rows == 2
        assert result.unique_products == 2
        assert len(result.products) == 2
        assert result.products[0].manufacturer == "Sony"
        assert result.products[0].model_code == "HDC-3500"
        # Quantity = row count per model code (each appears once)
        assert result.products[0].quantity == 1
        assert result.products[1].manufacturer == "Blackmagic"
        assert "Sony" in result.unique_manufacturers
        assert "Blackmagic" in result.unique_manufacturers

    def test_empty_rows_skipped(self):
        data = [
            ["Supplier", "Manufacturer", "ModelCode", "Description"],
            ["", "", "", ""],
            ["Acme", "Sony", "PVM-X2400", "Monitor"],
            ["", "", "", ""],
        ]
        result = parse_equipment_excel(_make_excel_bytes(data))
        assert result.total_rows == 1

    def test_no_header_detection(self):
        data = [
            ["Foo", "Bar", "Baz"],
            ["a", "b", "c"],
        ]
        result = parse_equipment_excel(_make_excel_bytes(data))
        assert result.ok is False
        assert any("header" in e.lower() for e in result.errors)

    def test_alternate_header_names(self):
        data = [
            ["Supplier", "Manufacturer", "Model Code", "Description", "Qty"],
            ["Vendor", "Grass Valley", "LDX-86N", "Camera", 3],
        ]
        result = parse_equipment_excel(_make_excel_bytes(data))
        assert result.ok is True
        assert result.products[0].model_code == "LDX-86N"
        # Quantity = row count (1 row), not column value
        assert result.products[0].quantity == 1

    def test_physical_dimensions_parsed(self):
        data = [
            ["Supplier", "Manufacturer", "ModelCode", "Description", "Weight", "Height", "Power"],
            ["Vendor", "Evertz", "EQX-32", "Router Frame", "50", "8", "500"],
        ]
        result = parse_equipment_excel(_make_excel_bytes(data))
        assert result.products[0].weight == "50"
        assert result.products[0].height == "8"
        assert result.products[0].power == "500"

    def test_invalid_file(self):
        result = parse_equipment_excel(b"not an excel file")
        assert result.ok is False
        assert len(result.errors) > 0

    def test_specific_sheet_name(self):
        wb = Workbook()
        ws1 = wb.active
        ws1.title = "Cover"
        ws1.append(["Nothing useful here"])
        ws2 = wb.create_sheet("Equipment")
        ws2.append(["Supplier", "Manufacturer", "ModelCode", "Description", "Quantity"])
        ws2.append(["Vendor", "Sony", "FX9", "Cinema Camera", 1])
        buf = io.BytesIO()
        wb.save(buf)

        result = parse_equipment_excel(buf.getvalue(), sheet_name="Equipment")
        assert result.ok is True
        assert result.total_rows == 1
        assert result.products[0].model_code == "FX9"

    def test_unique_suppliers_collected(self):
        data = [
            ["Supplier", "Manufacturer", "ModelCode"],
            ["VendorA", "Sony", "MDL-1"],
            ["VendorB", "Panasonic", "MDL-2"],
            ["VendorA", "Canon", "MDL-3"],
        ]
        result = parse_equipment_excel(_make_excel_bytes(data))
        assert set(result.unique_suppliers) == {"VendorA", "VendorB"}

    def test_new_format_5_columns_with_manufacturer(self):
        data = [
            ["Model Code/Product Code", "Model", "Description", "Qty", "Manufacturer"],
            ["AJA-HA5-12G", "HA5-12G", "HDMI 2.0 to 12G-SDI Conversion", 1, "AJA VIDEO SYSTEMS INC"],
            ["GV-K-FRM-100CXP", "K-FRM-100CXP", "K-Frame XP Compact", 1, "Grass Valley Nederland BV"],
        ]
        result = parse_equipment_excel(_make_excel_bytes(data))
        assert result.ok is True
        assert result.unique_products == 2
        assert result.products[0].manufacturer == "AJA VIDEO SYSTEMS INC"
        assert result.products[1].manufacturer == "Grass Valley Nederland BV"
        assert "AJA VIDEO SYSTEMS INC" in result.unique_manufacturers

    def test_qty_is_row_count_not_formula_value(self):
        """When same model code appears 4 times, qty should be 4 regardless of Qty column."""
        data = [
            ["Model Code/Product Code", "Model", "Description", "Qty", "Manufacturer"],
            ["AJA-PAK2000-X4", "PAK2000-X4", "2TB SSD Module", 1, "AJA"],
            ["AJA-PAK2000-X4", "PAK2000-X4", "2TB SSD Module", 2, "AJA"],
            ["AJA-PAK2000-X4", "PAK2000-X4", "2TB SSD Module", 3, "AJA"],
            ["AJA-PAK2000-X4", "PAK2000-X4", "2TB SSD Module", 4, "AJA"],
        ]
        result = parse_equipment_excel(_make_excel_bytes(data))
        assert result.unique_products == 1
        assert result.products[0].quantity == 4  # row count, NOT sum of 1+2+3+4
        assert result.duplicates_merged == 3

    def test_formula_qty_strings_ignored(self):
        """Qty column with formula strings should be handled gracefully."""
        data = [
            ["Model Code/Product Code", "Model", "Description", "Qty", "Manufacturer"],
            ["TEST-001", "TestModel", "Test Device", "=IF(A1=A2,1,0)", "TestMfr"],
            ["TEST-001", "TestModel", "Test Device", "=IF(A2=A3,2,0)", "TestMfr"],
        ]
        result = parse_equipment_excel(_make_excel_bytes(data))
        assert result.unique_products == 1
        assert result.products[0].quantity == 2  # 2 rows = qty 2

    def test_model_field_parsed_separately(self):
        """The 'Model' column should be stored in the model field, not model_code."""
        data = [
            ["Model Code/Product Code", "Model", "Description", "Qty", "Manufacturer"],
            ["AJA-HA5-12G", "HA5-12G", "HDMI Converter", 1, "AJA"],
        ]
        result = parse_equipment_excel(_make_excel_bytes(data))
        assert result.ok is True
        assert result.products[0].model_code == "AJA-HA5-12G"
        assert result.products[0].model == "HA5-12G"

    def test_duplicates_merged_count(self):
        """Verify duplicates_merged counts correctly."""
        data = [
            ["Model Code/Product Code", "Model", "Description", "Qty", "Manufacturer"],
            ["CODE-A", "Model A", "Desc A", 1, "Mfr A"],
            ["CODE-B", "Model B", "Desc B", 1, "Mfr B"],
            ["CODE-A", "Model A", "Desc A", 2, "Mfr A"],
            ["CODE-B", "Model B", "Desc B", 2, "Mfr B"],
            ["CODE-A", "Model A", "Desc A", 3, "Mfr A"],
        ]
        result = parse_equipment_excel(_make_excel_bytes(data))
        assert result.unique_products == 2
        assert result.total_rows == 5
        assert result.duplicates_merged == 3  # 5 total - 2 unique = 3 merged
