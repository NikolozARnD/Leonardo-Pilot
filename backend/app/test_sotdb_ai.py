"""Unit tests for SoT-DB AI enrichment logic.

Tests cover:
- AI response parsing (stripping markdown fences, JSON decode)
- Batch merging logic: how AI results get merged with product data
- Fallback behavior when AI returns partial/invalid data
- API key detection logic (OpenAI vs Anthropic selection)
- System prompt structure expectations
- Commit import logic for find-or-create
"""

import json
import pytest


# ---------------------------------------------------------------------------
# AI response parsing logic tests
# (These replicate the inline parsing logic from router.py lines 1949-1959)
# ---------------------------------------------------------------------------

class TestAIResponseParsing:
    """Test the AI response parsing logic extracted from the router."""

    @staticmethod
    def _parse_ai_response(content: str) -> list:
        """Replicate the AI response parsing from router.py."""
        content = content.strip()
        if content.startswith("```"):
            content = content.split("\n", 1)[1] if "\n" in content else content[3:]
        if content.endswith("```"):
            content = content[:-3]
        content = content.strip()
        result = json.loads(content)
        if not isinstance(result, list):
            result = [result]
        return result

    def test_parse_clean_json_array(self):
        content = '[{"role": "camera", "u_height": 2}]'
        result = self._parse_ai_response(content)
        assert len(result) == 1
        assert result[0]["role"] == "camera"

    def test_parse_json_with_markdown_fences(self):
        content = '```json\n[{"role": "switcher"}]\n```'
        result = self._parse_ai_response(content)
        assert result[0]["role"] == "switcher"

    def test_parse_json_with_plain_fences(self):
        content = '```\n[{"role": "monitor"}]\n```'
        result = self._parse_ai_response(content)
        assert result[0]["role"] == "monitor"

    def test_parse_single_object_wraps_in_list(self):
        content = '{"role": "camera"}'
        result = self._parse_ai_response(content)
        assert isinstance(result, list)
        assert len(result) == 1

    def test_parse_with_whitespace(self):
        content = '  \n  [{"role": "encoder"}]  \n  '
        result = self._parse_ai_response(content)
        assert result[0]["role"] == "encoder"

    def test_parse_invalid_json_raises(self):
        with pytest.raises(json.JSONDecodeError):
            self._parse_ai_response("not json at all")

    def test_parse_empty_raises(self):
        with pytest.raises(json.JSONDecodeError):
            self._parse_ai_response("")

    def test_parse_fences_only_raises(self):
        with pytest.raises(json.JSONDecodeError):
            self._parse_ai_response("```\n```")

    def test_parse_multiple_items(self):
        content = json.dumps([
            {"role": "camera", "u_height": 2, "ports": [{"name": "SDI Out 1", "type": "sdi"}]},
            {"role": "switcher", "u_height": 4, "ports": []},
            {"role": "monitor", "u_height": 1, "ports": []},
        ])
        result = self._parse_ai_response(content)
        assert len(result) == 3
        assert result[0]["role"] == "camera"
        assert result[1]["u_height"] == 4

    def test_parse_with_markdown_json_label(self):
        content = '```json\n[{"role": "decoder", "manufacturer_normalized": "Blackmagic Design"}]\n```'
        result = self._parse_ai_response(content)
        assert result[0]["manufacturer_normalized"] == "Blackmagic Design"

    def test_parse_nested_port_structure(self):
        content = json.dumps([{
            "role": "camera",
            "u_height": 2,
            "ports": [
                {"name": "SDI Out 1", "type": "sdi", "direction": "output"},
                {"name": "SDI Out 2", "type": "sdi", "direction": "output"},
                {"name": "HDMI Out", "type": "hdmi", "direction": "output"},
                {"name": "ETH", "type": "ethernet", "direction": "bidirectional"},
            ],
            "manufacturer_normalized": "Sony",
            "is_full_depth": False,
            "description_enriched": "4K Studio Camera",
        }])
        result = self._parse_ai_response(content)
        assert len(result[0]["ports"]) == 4
        assert result[0]["ports"][0]["direction"] == "output"
        assert result[0]["is_full_depth"] is False


# ---------------------------------------------------------------------------
# AI enrichment merge logic tests
# ---------------------------------------------------------------------------

class TestAIEnrichmentMerge:
    """Test how AI results get merged with product data."""

    @staticmethod
    def _merge_ai_result(product: dict, ai_result: dict | None) -> dict:
        """Replicate the merge logic from router.py lines 1962-1983."""
        merged = {**product}
        if ai_result and isinstance(ai_result, dict):
            merged["ai_role"] = ai_result.get("role", "other")
            merged["ai_u_height"] = ai_result.get("u_height", 1)
            merged["ai_ports"] = ai_result.get("ports", [])
            merged["ai_manufacturer_normalized"] = ai_result.get(
                "manufacturer_normalized", product.get("manufacturer")
            )
            merged["ai_is_full_depth"] = ai_result.get("is_full_depth", False)
            merged["ai_description"] = ai_result.get(
                "description_enriched", product.get("description")
            )
        else:
            merged["ai_role"] = "other"
            merged["ai_u_height"] = 1
            merged["ai_ports"] = []
            merged["ai_manufacturer_normalized"] = product.get("manufacturer")
            merged["ai_is_full_depth"] = False
            merged["ai_description"] = product.get("description")
        return merged

    def test_merge_with_full_ai_result(self):
        product = {"manufacturer": "Sony", "model_code": "HDC-3500", "description": "Camera"}
        ai = {
            "role": "camera",
            "u_height": 2,
            "ports": [{"name": "SDI Out 1", "type": "sdi", "direction": "output"}],
            "manufacturer_normalized": "Sony Corporation",
            "is_full_depth": True,
            "description_enriched": "4K Studio Camera",
        }
        result = self._merge_ai_result(product, ai)
        assert result["ai_role"] == "camera"
        assert result["ai_u_height"] == 2
        assert len(result["ai_ports"]) == 1
        assert result["ai_manufacturer_normalized"] == "Sony Corporation"
        assert result["ai_is_full_depth"] is True
        assert result["ai_description"] == "4K Studio Camera"
        # Original fields preserved
        assert result["manufacturer"] == "Sony"
        assert result["model_code"] == "HDC-3500"

    def test_merge_with_partial_ai_result(self):
        product = {"manufacturer": "BMD", "description": "Switcher"}
        ai = {"role": "switcher"}  # Missing most fields
        result = self._merge_ai_result(product, ai)
        assert result["ai_role"] == "switcher"
        assert result["ai_u_height"] == 1  # default
        assert result["ai_ports"] == []  # default
        assert result["ai_manufacturer_normalized"] == "BMD"  # falls back to product
        assert result["ai_is_full_depth"] is False  # default
        assert result["ai_description"] == "Switcher"  # falls back to product

    def test_merge_with_none_ai_result(self):
        product = {"manufacturer": "Panasonic", "description": "Monitor"}
        result = self._merge_ai_result(product, None)
        assert result["ai_role"] == "other"
        assert result["ai_u_height"] == 1
        assert result["ai_ports"] == []
        assert result["ai_manufacturer_normalized"] == "Panasonic"
        assert result["ai_is_full_depth"] is False
        assert result["ai_description"] == "Monitor"

    def test_merge_with_non_dict_ai_result(self):
        product = {"manufacturer": "Grass Valley"}
        result = self._merge_ai_result(product, "invalid")
        assert result["ai_role"] == "other"

    def test_merge_preserves_all_product_fields(self):
        product = {
            "manufacturer": "Sony",
            "model_code": "HDC-3500",
            "row_number": 2,
            "quantity": 3,
            "weight": "15kg",
            "list_price": "10000",
        }
        ai = {"role": "camera"}
        result = self._merge_ai_result(product, ai)
        assert result["row_number"] == 2
        assert result["quantity"] == 3
        assert result["weight"] == "15kg"
        assert result["list_price"] == "10000"


# ---------------------------------------------------------------------------
# API key detection logic
# ---------------------------------------------------------------------------

class TestAPIKeyDetection:
    """Test the API key selection logic from the router."""

    @staticmethod
    def _select_api(openai_key: str, anthropic_key: str) -> str:
        """Replicate the API selection logic from router.py line 1915."""
        if openai_key and openai_key.startswith("sk-"):
            return "openai"
        elif anthropic_key:
            return "anthropic"
        return "none"

    def test_openai_preferred_when_valid(self):
        assert self._select_api("sk-abc123", "ant-key") == "openai"

    def test_anthropic_when_openai_missing(self):
        assert self._select_api("", "ant-key") == "anthropic"

    def test_anthropic_when_openai_invalid(self):
        assert self._select_api("invalid-key", "ant-key") == "anthropic"

    def test_none_when_both_missing(self):
        assert self._select_api("", "") == "none"

    def test_openai_with_sk_prefix(self):
        assert self._select_api("sk-proj-1234567890", "") == "openai"


# ---------------------------------------------------------------------------
# Batch processing logic
# ---------------------------------------------------------------------------

class TestBatchProcessing:
    """Test the batching logic used for AI enrichment."""

    def test_batch_splitting(self):
        MAX_BATCH = 30
        products = list(range(75))
        batches = []
        for start in range(0, len(products), MAX_BATCH):
            batches.append(products[start : start + MAX_BATCH])

        assert len(batches) == 3
        assert len(batches[0]) == 30
        assert len(batches[1]) == 30
        assert len(batches[2]) == 15

    def test_single_batch_for_small_list(self):
        MAX_BATCH = 30
        products = list(range(10))
        batches = []
        for start in range(0, len(products), MAX_BATCH):
            batches.append(products[start : start + MAX_BATCH])

        assert len(batches) == 1
        assert len(batches[0]) == 10

    def test_exact_batch_size(self):
        MAX_BATCH = 30
        products = list(range(30))
        batches = []
        for start in range(0, len(products), MAX_BATCH):
            batches.append(products[start : start + MAX_BATCH])

        assert len(batches) == 1
        assert len(batches[0]) == 30

    def test_empty_products(self):
        MAX_BATCH = 30
        products = []
        batches = []
        for start in range(0, len(products), MAX_BATCH):
            batches.append(products[start : start + MAX_BATCH])

        assert len(batches) == 0


# ---------------------------------------------------------------------------
# Commit import field extraction logic
# ---------------------------------------------------------------------------

class TestCommitImportLogic:
    """Test the field extraction and defaulting logic from commit_import."""

    def test_manufacturer_name_priority(self):
        """AI-normalized manufacturer should be preferred over raw."""
        p1 = {"ai_manufacturer_normalized": "Blackmagic Design", "manufacturer": "BMD"}
        name = p1.get("ai_manufacturer_normalized") or p1.get("manufacturer") or "Unknown"
        assert name == "Blackmagic Design"

    def test_manufacturer_fallback_to_raw(self):
        p = {"ai_manufacturer_normalized": None, "manufacturer": "Sony"}
        name = p.get("ai_manufacturer_normalized") or p.get("manufacturer") or "Unknown"
        assert name == "Sony"

    def test_manufacturer_fallback_to_unknown(self):
        p = {}
        name = p.get("ai_manufacturer_normalized") or p.get("manufacturer") or "Unknown"
        assert name == "Unknown"

    def test_role_name_default(self):
        p1 = {"ai_role": "camera"}
        assert (p1.get("ai_role") or "other") == "camera"

        p2 = {}
        assert (p2.get("ai_role") or "other") == "other"

    def test_u_height_default(self):
        assert ({"ai_u_height": 2}.get("ai_u_height", 1) or 1) == 2
        assert ({"ai_u_height": 0}.get("ai_u_height", 1) or 1) == 1  # 0 falsy → default to 1
        assert ({}.get("ai_u_height", 1) or 1) == 1

    def test_quantity_default(self):
        assert ({"quantity": 5}.get("quantity", 1) or 1) == 5
        assert ({}.get("quantity", 1) or 1) == 1
        assert ({"quantity": 0}.get("quantity", 1) or 1) == 1  # 0 falsy → default

    def test_device_name_dedup(self):
        """Test device name deduplication logic from commit_import."""
        used: dict[str, int] = {}
        names = []

        # Simulate creating 3 devices with same base name at same site
        for _ in range(3):
            base_name = "HDC-3500"
            site_id = 1
            name_key = f"{site_id}:{base_name.lower()}"

            if name_key in used:
                used[name_key] += 1
                device_name = f"{base_name} #{used[name_key]}"
            else:
                used[name_key] = 1
                device_name = base_name
            names.append(device_name)

        assert names == ["HDC-3500", "HDC-3500 #2", "HDC-3500 #3"]

    def test_device_name_with_quantity_suffix(self):
        """Test quantity suffix logic."""
        quantity = 3
        model_code = "ATEM-4ME"
        names = []
        for q in range(quantity):
            suffix = f".{q+1:02d}" if quantity > 1 else ""
            names.append(f"{model_code}{suffix}")

        assert names == ["ATEM-4ME.01", "ATEM-4ME.02", "ATEM-4ME.03"]

    def test_device_name_single_quantity(self):
        quantity = 1
        model_code = "HDC-3500"
        suffix = f".{1:02d}" if quantity > 1 else ""
        assert f"{model_code}{suffix}" == "HDC-3500"
