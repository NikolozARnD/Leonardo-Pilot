"""Graph factory helpers used by all test files."""

from __future__ import annotations

from typing import List


def make_port(family: str, direction: str, index: int) -> dict:
    return {
        "id": f"{family} {direction} {index}",
        "family": family,
        "direction": direction,
        "index": index,
    }


def make_device(id: str, role: str, ports: List[dict]) -> dict:
    return {"id": id, "role": role, "ports": ports}


def make_connection(
    from_dev: str,
    from_port: str,
    to_dev: str,
    to_port: str,
    family: str = "SDI",
) -> dict:
    return {
        "fromDevice": from_dev,
        "fromPort": from_port,
        "toDevice": to_dev,
        "toPort": to_port,
        "family": family,
    }


def camera(id: str = "cam-001", outputs: int = 1) -> dict:
    ports = [make_port("SDI", "Output", i) for i in range(1, outputs + 1)]
    return make_device(id, "camera", ports)


def monitor(id: str = "mon-001", inputs: int = 1) -> dict:
    ports = [make_port("SDI", "Input", i) for i in range(1, inputs + 1)]
    return make_device(id, "monitor", ports)


def switcher(id: str = "sw-001", inputs: int = 4, outputs: int = 1) -> dict:
    ports = [make_port("SDI", "Input", i) for i in range(1, inputs + 1)]
    ports += [make_port("SDI", "Output", i) for i in range(1, outputs + 1)]
    return make_device(id, "switcher", ports)


def router(id: str = "rtr-001", inputs: int = 16, outputs: int = 16) -> dict:
    ports = [make_port("SDI", "Input", i) for i in range(1, inputs + 1)]
    ports += [make_port("SDI", "Output", i) for i in range(1, outputs + 1)]
    return make_device(id, "router", ports)


def graph(
    devices: List[dict],
    connections: List[dict],
    policy: str = "mixed-allowed",
) -> dict:
    return {"devices": devices, "connections": connections, "policy": policy}


def simple_graph() -> dict:
    cam = camera("cam-001", outputs=1)
    mon = monitor("mon-001", inputs=1)
    conn = make_connection("cam-001", "SDI Output 1", "mon-001", "SDI Input 1")
    return graph([cam, mon], [conn])


def studio_graph() -> dict:
    cams = [camera(f"cam-{i:03d}", outputs=1) for i in range(1, 5)]
    rtr = router("rtr-001", inputs=4, outputs=2)
    mons = [monitor(f"mon-{i:03d}", inputs=1) for i in range(1, 3)]

    connections = []
    for i in range(1, 5):
        connections.append(
            make_connection(
                f"cam-{i:03d}",
                "SDI Output 1",
                "rtr-001",
                f"SDI Input {i}",
            )
        )
    for i in range(1, 3):
        connections.append(
            make_connection(
                "rtr-001",
                f"SDI Output {i}",
                f"mon-{i:03d}",
                "SDI Input 1",
            )
        )

    return graph(cams + [rtr] + mons, connections)
