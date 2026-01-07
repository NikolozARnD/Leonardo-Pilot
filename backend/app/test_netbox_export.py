import pytest

from .netbox_export import _infer_termination_family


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
