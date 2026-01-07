import pytest
from fastapi import HTTPException

from . import netbox
from .netbox import (
    EnsureDeviceBody,
    SyncRackPort,
    _canonical_device_base_name,
    _canonical_device_display_name,
    _disambiguate_ports,
    _infer_direction,
    _is_position_occupied_error,
    _normalize_face,
)


@pytest.mark.parametrize(
    "description,expected",
    [
        ("[LEONARDO] dir=in", "IN"),
        ("something DIR=out extra", "OUT"),
        ("no hint", None),
        (None, None),
    ],
)
def test_infer_direction(description, expected):
    assert _infer_direction(description) == expected


def test_disambiguate_ports_preserves_in_out_sets():
    ports = [
        SyncRackPort(name="SDI 1", direction="IN"),
        SyncRackPort(name="SDI 1", direction="OUT"),
    ]

    results = _disambiguate_ports(ports, kind="interface")
    names = [item[1] for item in results]

    assert "SDI 1 (IN)" in names
    assert "SDI 1 (OUT)" in names


def test_disambiguate_ports_handles_duplicates_per_direction():
    ports = [
        SyncRackPort(name="SDI", direction="IN"),
        SyncRackPort(name="SDI", direction="IN"),
    ]

    results = _disambiguate_ports(ports, kind="rear_port")
    names = [item[1] for item in results]

    assert any(name.endswith("-2") for name in names)


def test_normalize_face_handles_string_and_dict():
    assert _normalize_face(None) == "front"
    assert _normalize_face("FRONT") == "front"
    assert _normalize_face({"value": "rear", "label": "Rear"}) == "rear"
    assert _normalize_face({"label": "Front"}) == "front"


def test_canonical_device_names_strip_prefix_suffix():
    assert _canonical_device_base_name("s ccu.01-35") == "ccu.01"
    assert _canonical_device_display_name("s ccu.01-35") == "s ccu.01"
    assert _canonical_device_base_name("r node-2") == "node"


def test_position_occupied_error_accepts_u_field():
    detail = {
        "u": [
            "U18.0 is already occupied or does not have sufficient space to accommodate this device type: HDC3500 (3.0U)"
        ]
    }
    assert _is_position_occupied_error(detail) is True


@pytest.mark.anyio
async def test_ensure_device_reuses_position_conflict_device(monkeypatch):
    netbox._CANONICAL_DEVICE_CACHE.clear()

    async def fake_prepare_device(_body):
        return {
            "payload": {
                "name": "s ccu.01-35",
                "site": 2026,
                "role": 5,
                "device_type": 99,
                "rack": 10,
                "position": 18,
                "face": "front",
            },
            "resolved": {"site_id": 2026},
        }

    async def fake_create_device(_body):
        raise HTTPException(
            status_code=400,
            detail={
                "u": [
                    "U18.0 is already occupied or does not have sufficient space to accommodate this device type: HDC3500 (3.0U)"
                ]
            },
        )

    async def fake_find_device(*_args, **_kwargs):
        return None

    async def fake_nb_list_results(*_args, **_kwargs):
        return []

    async def fake_find_existing_device_for_slot(**_kwargs):
        return {"id": 155, "name": "CCU.01", "device_type": {"id": 99}}

    monkeypatch.setattr(netbox, "prepare_device", fake_prepare_device)
    monkeypatch.setattr(netbox, "create_device", fake_create_device)
    monkeypatch.setattr(netbox, "_find_device_by_name_and_site", fake_find_device)
    monkeypatch.setattr(netbox, "_nb_list_results", fake_nb_list_results)
    monkeypatch.setattr(netbox, "_find_existing_device_for_slot", fake_find_existing_device_for_slot)

    result = await netbox.ensure_device(
        EnsureDeviceBody(name="s ccu.01-35", site="2026", role="role", device_type="type")
    )
    assert result["created"] is False
    assert result["device"]["id"] == 155
