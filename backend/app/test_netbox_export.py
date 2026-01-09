import pytest

from .netbox_export import _infer_termination_family, getCanonicalCableKey


def test_infer_termination_family_prefers_explicit():
    raw = {"from": {"portKind": "rear_port"}, "to": {"nbFamily": "front"}}
    assert _infer_termination_family(raw, "from", None) == "rear"
    assert _infer_termination_family(raw, "to", None) == "front"


def test_infer_termination_family_defaults_sdi_to_rear():
    raw = {"family": "SDI"}
    assert _infer_termination_family(raw, "from", None) == "rear"


def test_infer_termination_family_falls_back_to_interface():
    raw = {}
    assert _infer_termination_family(raw, "from", None) == "interface"


def test_canonical_cable_key_is_order_invariant():
    key_a = getCanonicalCableKey(
        label=None,
        a_device="Device-A",
        a_port="Port-1",
        a_family="interface",
        b_device="Device-B",
        b_port="Port-2",
        b_family="rear",
    )
    key_b = getCanonicalCableKey(
        label=None,
        a_device="Device-B",
        a_port="Port-2",
        a_family="rear",
        b_device="Device-A",
        b_port="Port-1",
        b_family="interface",
    )
    assert key_a == key_b
