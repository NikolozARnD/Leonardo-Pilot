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
        assert len(result.products) == 2
        assert result.products[0].manufacturer == "Sony"
        assert result.products[0].model_code == "HDC-3500"
        assert result.products[0].quantity == 2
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
        assert result.products[0].quantity == 3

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
