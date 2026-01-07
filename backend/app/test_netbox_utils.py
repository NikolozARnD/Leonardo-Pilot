import pytest

from .netbox import _disambiguate_ports, _infer_direction, _normalize_face, SyncRackPort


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
